// Prueba local de functions/api/order.ts sin Cloudflare: la empaqueta con esbuild y la
// ejecuta en Node con DRY_RUN=1 (no manda correos). Guarda las vistas previas en tools/out/.
// Uso: node tools/test-order.mjs
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

mkdirSync('tools/out', { recursive: true });
await build({
  entryPoints: { order: 'functions/api/order.ts', calendar: 'functions/api/calendar.ts', discount: 'functions/api/discount.ts', vacation: 'src/data/vacation.ts', loyalty: 'src/data/loyalty.ts' },
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  outdir: 'tools/out',
  outExtension: { '.js': '.mjs' },
  logLevel: 'error',
  plugins: [
    {
      name: 'stub-cloudflare',
      setup(b) {
        b.onResolve({ filter: /^cloudflare:sockets$/ }, () => ({ path: 'stub', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
          contents: 'export const connect = () => { throw new Error("no sockets in test") };',
        }));
      },
    },
  ],
});
const { onRequestPost } = await import(pathToFileURL('tools/out/order.mjs').href + `?t=${Date.now()}`);
const { onRequestGet: calendarGet } = await import(pathToFileURL('tools/out/calendar.mjs').href + `?t=${Date.now()}`);
const env = { TURNSTILE_SECRET: '1x0000000000000000000000000000000AA', DRY_RUN: '1' };
const call = async (body) => {
  const request = new Request('https://goldenbites.pages.dev/api/order', { method: 'POST', body: JSON.stringify(body) });
  const res = await onRequestPost({ request, env });
  return { status: res.status, body: await res.json() };
};
const totalOf = (r) => r.body.owner?.text.match(/TOTAL: (\$[\d,]+)/)?.[1];
let failures = 0;
const check = (ok, label) => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
};

const customer = {
  nombre: 'Cliente Prueba',
  telefono: '662 000 0000',
  email: 'cliente@example.com',
  entrega: 'A domicilio',
  lat: '29.0950',
  lng: '-110.9970',
  direccion: 'Calle Falsa 123, Col. Centro',
  fecha: '2026-12-05',
  hora: '16:30',
  pago: 'Transferencia',
  notas: 'Es para regalo <b>hola</b>',
};
const good = {
  token: 'test',
  items: [
    { kind: 'box', boxId: 'box6', cookies: ['nutella', 'nutella', 'ferrero', 'bday', 'pistache', 'red-velvet'] },
    { kind: 'loose', cookies: ['reeses', 'smores'] },
  ],
  customer,
};
const box4 = [{ kind: 'box', boxId: 'box4', cookies: ['chispas', 'chispas', 'chispas', 'chispas'] }]; // $120

const ok = await call(good);
console.log('valid order  →', ok.status, ok.body.folio, '|', ok.body.owner?.subject);
writeFileSync('tools/out/owner.html', ok.body.owner.html);
writeFileSync('tools/out/client.html', ok.body.client.html);

const invalid = [
  ['no token', { ...good, token: '' }, 403],
  ['incomplete box', { ...good, items: [{ kind: 'box', boxId: 'box6', cookies: ['nutella'] }] }, 422],
  ['unknown cookie', { ...good, items: [{ kind: 'box', boxId: 'box4', cookies: ['x', 'y', 'z', 'w'] }] }, 422],
  ['bad email', { ...good, customer: { ...customer, email: 'nope' } }, 422],
  ['no address', { ...good, customer: { ...customer, direccion: '' } }, 422],
  ['outside service area', { ...good, customer: { ...customer, lat: '28.8231', lng: '-111.9406' } }, 422],
  ['empty', { ...good, items: [] }, 422],
  ['no pin', { ...good, customer: { ...customer, lat: '', lng: '' } }, 422],
  ['client-sent zona is ignored', { ...good, items: [{ kind: 'box', boxId: 'box4', cookies: ['chispas', 'chispas', 'chispas', 'chispas'] }], customer: { ...customer, zona: 'cerca', lat: '29.0700', lng: '-110.9300' } }, 200],
];
for (const [name, body, want] of invalid) {
  const r = await call(body);
  check(r.status === want, `${name} → ${r.status} ${r.body.error ?? ''}`);
}

check(totalOf(ok) === '$345', `$345 en galletas (≥ $300) → envío gratis → ${totalOf(ok)}`);
const near = await call({ ...good, items: box4 });
check(totalOf(near) === '$170', `$120 + cerca $50 → ${totalOf(near)}`);
const far = await call({ ...good, items: box4, customer: { ...customer, lat: '29.0700', lng: '-110.9300' } });
check(totalOf(far) === '$200', `$120 + más lejos $80 → ${totalOf(far)}`);
const pick = await call({ ...good, items: box4, customer: { ...customer, entrega: 'Pick-up' } });
check(totalOf(pick) === '$120', `pick-up sin envío → ${totalOf(pick)}`);
check(ok.body.owner.html.includes('&lt;b&gt;hola'), 'customer notes are escaped');
check(near.body.owner.html.includes('google.com/maps/search/?api=1&query=' + encodeURIComponent('Calle Falsa 123, Col. Centro, Hermosillo, Sonora')), 'owner email: botón de Google Maps busca la dirección escrita');
writeFileSync('tools/out/owner-envio.html', near.body.owner.html);

// --- envío real simulado por Brevo (se intercepta fetch; no sale nada a internet) ---
{
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.brevo.com/')) {
      sent.push({ key: init.headers['api-key'], body: JSON.parse(init.body) });
      return new Response('{"messageId":"x"}', { status: 201 });
    }
    return realFetch(url, init);
  };
  const brevoEnv = { TURNSTILE_SECRET: env.TURNSTILE_SECRET, BREVO_API_KEY: 'test-key', MAIL_FROM: 'pedidos@goldenbiteshmo.com', ORDER_TO: 'goldenbites.hmo@gmail.com' };
  const res = await onRequestPost({
    request: new Request('https://goldenbites.pages.dev/api/order', { method: 'POST', body: JSON.stringify(good) }),
    env: brevoEnv,
  });
  const out = await res.json();
  check(res.status === 200 && out.ok, `brevo: pedido aceptado → ${res.status}`);
  check(sent.length === 2, `brevo: 2 correos enviados → ${sent.length}`);
  check(sent[0]?.body.to[0].email === 'goldenbites.hmo@gmail.com' && sent[0]?.body.replyTo.email === 'cliente@example.com', 'brevo: pedido a ti, responder va al cliente');
  check(sent[1]?.body.to[0].email === 'cliente@example.com', 'brevo: confirmación al cliente');
  check(sent.every((s) => s.key === 'test-key' && s.body.sender.email === 'pedidos@goldenbiteshmo.com'), 'brevo: clave y remitente pedidos@goldenbiteshmo.com');
check(sent[1]?.body.replyTo?.email === 'goldenbites.hmo@gmail.com', 'brevo: si el cliente responde, te llega a tu Gmail');

  // calendario: 5 dic 2026 a las 16:30 en Hermosillo (UTC-7) = 23:30 UTC
  // el correo trae un enlace a /api/calendar; se sigue y se lee el .ics que regresa
  const icsOf = async (s) => {
    const m = (s.body.htmlContent ?? '').match(/href="(https:\/\/goldenbites\.pages\.dev\/api\/calendar\?[^"]+)"/);
    if (!m) return '';
    const res = await calendarGet({ request: new Request(m[1].replace(/&amp;/g, '&')) });
    return res.headers.get('Content-Type')?.startsWith('text/calendar') ? res.text() : '';
  };
  const ownerIcs = await icsOf(sent[0] ?? { body: {} });
  const clientIcs = await icsOf(sent[1] ?? { body: {} });
  writeFileSync('tools/out/pedido-negocio.ics', ownerIcs);
  check(sent.every((s) => !s.body.attachment), 'calendario: sin adjunto (Gmail no arma la tarjeta duplicada)');
  check(ownerIcs.length > 0 && clientIcs.length > 0, 'calendario: botón iPhone/Outlook descarga el .ics en los 2 correos');
  check(ownerIcs.includes('DTSTART:20261205T233000Z') && ownerIcs.includes('DTEND:20261206T003000Z'), 'calendario: 16:30 Hermosillo → 23:30 UTC, 1 hora');
  check(/SUMMARY:🍪 Entregar GB-\d{6}-\w{4} · Cliente Prueba/.test(ownerIcs), 'calendario: título del evento para ti');
  check(clientIcs.includes('SUMMARY:🍪 Tu pedido Golden Bites'), 'calendario: título del evento para el cliente');
  check(ownerIcs.includes('URL:https://www.google.com/maps/search/'), 'calendario: evento con enlace a Google Maps');
  check(
    ownerIcs.split('\r\n').every((l) => Buffer.byteLength(l) <= 75),
    'calendario: líneas del .ics ≤ 75 bytes (formato estándar)',
  );
  check(/dates=20261205T233000Z%2F20261206T003000Z/.test(sent[0]?.body.htmlContent ?? ''), 'calendario: botón de Google Calendar con la fecha correcta');

  const badCal = await calendarGet({ request: new Request('https://goldenbites.pages.dev/api/calendar?d=nope') });
  check(badCal.status === 400, `calendario: enlace inválido → ${badCal.status}`);

  sent.length = 0;
  await onRequestPost({
    request: new Request('https://goldenbites.pages.dev/api/order', {
      method: 'POST',
      body: JSON.stringify({ ...good, customer: { ...customer, hora: '' } }),
    }),
    env: brevoEnv,
  });
  const allDay = await icsOf(sent[0] ?? { body: {} });
  check(allDay.includes('DTSTART;VALUE=DATE:20261205') && allDay.includes('DTEND;VALUE=DATE:20261206'), 'calendario: sin hora → evento de todo el día');

  globalThis.fetch = async (url, init) =>
    String(url).startsWith('https://api.brevo.com/') ? new Response('{"message":"bad"}', { status: 401 }) : realFetch(url, init);
  const bad = await onRequestPost({
    request: new Request('https://goldenbites.pages.dev/api/order', { method: 'POST', body: JSON.stringify(good) }),
    env: brevoEnv,
  });
  check(bad.status === 502, `brevo caído → el cliente ve error (${bad.status})`);
  const none = await onRequestPost({
    request: new Request('https://goldenbites.pages.dev/api/order', { method: 'POST', body: JSON.stringify(good) }),
    env: { TURNSTILE_SECRET: env.TURNSTILE_SECRET, MAIL_FROM: 'x@y.com' },
  });
  check(none.status === 500, `sin proveedor configurado → ${none.status}`);
  globalThis.fetch = realFetch;
}

/* ------------------------------------------------ códigos de descuento --- */
{
  const fakeKV = () => {
    const m = new Map();
    return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => void m.set(k, v) };
  };
  const realNow = Date.now;
  const at = (iso) => (Date.now = () => new Date(iso).getTime());
  const kv = fakeKV();
  const denv = { ...env, GB_DESCUENTOS: kv };
  const order = (extra = {}, envX = denv) =>
    onRequestPost({
      request: new Request('https://goldenbites.pages.dev/api/order', {
        method: 'POST',
        body: JSON.stringify({ ...good, items: box4, customer: { ...customer, entrega: 'Pick-up' }, ...extra }),
      }),
      env: envX,
    }).then(async (r) => ({ status: r.status, body: await r.json() }));

  at('2026-11-30T12:00:00-07:00');
  let r = await order({ codigo: 'FIRSTBITE13' });
  check(r.status === 422 && /1 de diciembre/.test(r.body.error), `descuento: antes del 1 dic no aplica → ${r.body.error}`);

  at('2026-12-01T00:30:00-07:00');
  r = await order({ codigo: 'firstbite13 ' });
  const t = r.body.owner?.text ?? '';
  check(r.status === 200 && t.includes('Descuento FIRSTBITE13 (13%): −$16'), 'descuento: 13% de $120 = $16 (minúsculas y espacios aceptados)');
  check(totalOf(r) === '$104', `descuento: total $120 − $16 = ${totalOf(r)}`);
  check(r.body.client?.html.includes('−$16'), 'descuento: aparece en el correo del cliente');

  r = await order({ codigo: 'NOEXISTE' });
  check(r.status === 422 && r.body.field === 'codigo', 'descuento: código inexistente → error en el campo del código');

  at('2027-03-01T08:00:00-07:00');
  r = await order({ codigo: 'FIRSTBITE13' });
  check(r.status === 422 && /venció/.test(r.body.error), `descuento: después del 28 feb → ${r.body.error}`);
  at('2027-02-28T23:30:00-07:00');
  r = await order({ codigo: 'FIRSTBITE13' });
  check(r.status === 200, 'descuento: el 28 feb a las 11:30 pm todavía aplica (hora de Hermosillo)');

  r = await order({ codigo: 'FIRSTBITE13' }, { ...env });
  check(r.status === 422 && /no están disponibles/.test(r.body.error), 'descuento: sin KV configurado → no aplica (no se regala)');

  // una vez por cliente: con correo real (no DRY_RUN) se marca como usado
  const sentMails = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.brevo.com/')) {
      sentMails.push(JSON.parse(init.body));
      return new Response('{"messageId":"x"}', { status: 201 });
    }
    return realFetch(url, init);
  };
  const live = { TURNSTILE_SECRET: env.TURNSTILE_SECRET, BREVO_API_KEY: 'k', MAIL_FROM: 'pedidos@goldenbiteshmo.com', GB_DESCUENTOS: kv };
  r = await order({ codigo: 'FIRSTBITE13' }, live);
  check(r.status === 200, 'descuento: primer pedido real con código → aceptado');
  check(kv.m.has('FIRSTBITE13:tel:6620000000') && kv.m.has('FIRSTBITE13:mail:cliente@example.com'), 'descuento: queda guardado por teléfono y por correo');
  r = await order({ codigo: 'FIRSTBITE13', customer: { ...customer, entrega: 'Pick-up', email: 'otro@example.com' } }, live);
  check(r.status === 422 && /ya se usó/.test(r.body.error), 'descuento: mismo teléfono con otro correo → ya se usó');
  r = await order({ codigo: 'FIRSTBITE13', customer: { ...customer, entrega: 'Pick-up', telefono: '662 999 9999' } }, live);
  check(r.status === 422, 'descuento: mismo correo con otro teléfono → ya se usó');
  r = await order({}, live);
  check(r.status === 200, 'descuento: el mismo cliente puede seguir comprando sin código');

  // si el correo a ti falla, el código NO se gasta
  const kv2 = fakeKV();
  globalThis.fetch = async (url, init) =>
    String(url).startsWith('https://api.brevo.com/') ? new Response('{}', { status: 500 }) : realFetch(url, init);
  r = await order({ codigo: 'FIRSTBITE13' }, { ...live, GB_DESCUENTOS: kv2 });
  check(r.status === 502 && kv2.m.size === 0, 'descuento: si el pedido no se envía, el código no se gasta');

  // /api/discount
  const { onRequestPost: discountPost } = await import(pathToFileURL('tools/out/discount.mjs').href + `?t=${Date.now()}`);
  const ask = async (body, e = { GB_DESCUENTOS: kv }) => {
    const res = await discountPost({ request: new Request('https://x/api/discount', { method: 'POST', body: JSON.stringify(body) }), env: e });
    return { status: res.status, body: await res.json() };
  };
  let q = await ask({ codigo: 'FIRSTBITE13', telefono: '662 000 0000', email: 'cliente@example.com' });
  check(q.status === 422 && /ya se usó/.test(q.body.error), 'api/discount: cliente que ya lo usó → aviso');
  q = await ask({ codigo: 'FIRSTBITE13', telefono: '6621112233', email: 'nuevo@example.com' });
  check(q.status === 200 && q.body.pct === 13, 'api/discount: cliente nuevo → 13%');

  globalThis.fetch = realFetch;
  Date.now = realNow;
}

// --- vacaciones (src/data/vacation.ts) ---
{
  const v = await import(pathToFileURL('tools/out/vacation.mjs').href + `?t=${Date.now()}`);
  const { from, resume } = v.vacation;
  const dayBefore = (iso) => new Date(Date.parse(iso) - 864e5).toISOString().slice(0, 10);
  let r = await call({ ...good, customer: { ...customer, fecha: from } });
  check(r.status === 422 && /vacaciones/.test(r.body.error), `vacaciones: ${from} (primer día) → rechazado`);
  r = await call({ ...good, customer: { ...customer, fecha: dayBefore(resume) } });
  check(r.status === 422, `vacaciones: ${dayBefore(resume)} (último día) → rechazado`);
  r = await call({ ...good, customer: { ...customer, fecha: resume } });
  check(r.status === 200, `vacaciones: ${resume} (regreso) → aceptado`);
  check(v.minDeliveryDate(dayBefore(from)) === resume, 'vacaciones: un día antes, la fecha mínima salta al regreso');
  check(v.minDeliveryDate(dayBefore(resume)) === resume, 'vacaciones: el último día, la fecha mínima es el regreso');
  check(v.minDeliveryDate(resume) > resume, 'vacaciones: ya de regreso, la fecha mínima es mañana');
  check(v.vacationNotice(from) && !v.vacationNotice(resume) && !v.vacationNotice(dayBefore(from)), 'vacaciones: el aviso solo se ve durante el periodo');
  check(/^lunes 4 de enero$/.test(v.resumeLabel()), `vacaciones: etiqueta "${v.resumeLabel()}"`);
}

// --- base de datos: el pedido se guarda (D1 falsa que anota lo que se ejecuta) ---
{
  const runs = [];
  const fakeDb = {
    prepare: (sql) => ({ bind: (...v) => ({ sql, v, run: async () => runs.push({ sql, v }), all: async () => ({ results: [] }), first: async () => null }) }),
    batch: async (stmts) => stmts.forEach((s) => runs.push(s)),
  };
  const r = await call({ ...good, customer: { ...customer, fecha: '2027-01-05' } });
  check(r.status === 200, 'base: sin GB_DB el pedido igual pasa');
  const request = new Request('https://x/api/order', { method: 'POST', body: JSON.stringify({ ...good, customer: { ...customer, fecha: '2027-01-05' } }) });
  const res = await onRequestPost({ request, env: { ...env, GB_DB: fakeDb } });
  const ins = runs.find((x) => x.sql.includes('INSERT INTO pedidos'));
  check(res.status === 200 && ins, 'base: con GB_DB se guarda el pedido');
  check(ins?.v.includes('2027-01-05') && ins?.v.includes('6620000000'), 'base: guarda fecha y teléfono de 10 dígitos');
  const gall = runs.filter((x) => x.sql.includes('pedido_galletas'));
  check(gall.reduce((s, x) => s + x.v[2], 0) === 8, 'base: 8 galletas en pedido_galletas');
  const broken = { ...fakeDb, batch: async () => { throw new Error('D1 caída'); } };
  const res2 = await onRequestPost({ request: new Request('https://x/api/order', { method: 'POST', body: JSON.stringify({ ...good, customer: { ...customer, fecha: '2027-01-05' } }) }), env: { ...env, GB_DB: broken } });
  check(res2.status === 200, 'base: si D1 falla, el pedido no se pierde (sale el correo)');
}

// --- /api/admin: login con código por correo ---
{
  await build({
    entryPoints: { login: 'functions/api/admin/login.ts', verify: 'functions/api/admin/verify.ts', 'admin-mw': 'functions/api/admin/_middleware.ts', authlib: 'functions/_lib/admin-auth.ts' },
    bundle: true, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], outdir: 'tools/out', outExtension: { '.js': '.mjs' }, logLevel: 'error',
    plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /^cloudflare:sockets$/ }, () => ({ path: 'stub', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const connect = () => { throw new Error(); };' })); } }],
  });
  const t = Date.now();
  const { onRequestPost: login } = await import(pathToFileURL('tools/out/login.mjs').href + `?t=${t}`);
  const { onRequestPost: verify } = await import(pathToFileURL('tools/out/verify.mjs').href + `?t=${t}`);
  const { onRequest: adminMw } = await import(pathToFileURL('tools/out/admin-mw.mjs').href + `?t=${t}`);
  const { adminEmail } = await import(pathToFileURL('tools/out/authlib.mjs').href + `?t=${t}`);
  const store = new Map();
  const kv = { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v), delete: async (k) => void store.delete(k) };
  const aenv = { GB_DESCUENTOS: kv, ADMIN_EMAILS: 'Admin@Example.com, otra@example.com', DRY_RUN: '1' };
  const site = 'https://goldenbiteshmo.com';
  const post = (fn, path, body, headers = {}) => fn({ request: new Request(site + path, { method: 'POST', headers: { Origin: site, ...headers }, body: JSON.stringify(body) }), env: aenv });
  const cookieOf = (res) => (res.headers.get('Set-Cookie') ?? '').split(';')[0];
  const asAdmin = (cookie, url = site + '/api/admin/orders') => new Request(url, { headers: cookie ? { Cookie: cookie } : {} });

  let r = await post(login, '/api/admin/login', { email: 'nadie@example.com' });
  let b = await r.json();
  check(r.status === 200 && !b.devCode, 'login: correo no autorizado → misma respuesta, sin código');
  r = await post(login, '/api/admin/login', { email: 'admin@example.com' });
  b = await r.json();
  check(r.status === 200 && /^\d{6}$/.test(b.devCode), 'login: correo autorizado → código de 6 dígitos');
  const code = b.devCode;
  r = await post(verify, '/api/admin/verify', { email: 'admin@example.com', code: code === '000000' ? '111111' : '000000' });
  check(r.status === 401 && !r.headers.get('Set-Cookie'), 'login: código equivocado → no entra');
  r = await post(verify, '/api/admin/verify', { email: 'admin@example.com', code });
  const cookie = cookieOf(r);
  check(r.status === 200 && cookie.startsWith('gb_admin='), 'login: código correcto → sesión');
  check(/HttpOnly/.test(r.headers.get('Set-Cookie')) && /SameSite=Strict/.test(r.headers.get('Set-Cookie')), 'login: cookie HttpOnly y SameSite');
  r = await post(verify, '/api/admin/verify', { email: 'admin@example.com', code });
  check(r.status === 401, 'login: el código solo sirve una vez');
  check((await adminEmail(asAdmin(cookie), aenv)) === 'admin@example.com', 'sesión: la cookie vale');
  const cparts = cookie.slice('gb_admin='.length).split('.');
  const s = cparts.pop();
  const e = cparts.pop();
  const m = cparts.join('.');
  check((await adminEmail(asAdmin(`gb_admin=${encodeURIComponent('otra@example.com')}.${e}.${s}`), aenv)) === null, 'sesión: cambiar el correo de la cookie → fuera');
  check((await adminEmail(asAdmin(`gb_admin=${m}.${Number(e) + 999}.${s}`), aenv)) === null, 'sesión: alargar la cookie → fuera');
  check((await adminEmail(asAdmin(cookie), aenv, Date.now() + 31 * 864e5)) === null, 'sesión: vence a los 30 días');
  check((await adminEmail(asAdmin(cookie), { ...aenv, ADMIN_EMAILS: 'otra@example.com' })) === null, 'sesión: si quitas el correo de ADMIN_EMAILS, ya no entra');
  check((await adminEmail(asAdmin(''), aenv)) === null, 'sesión: sin cookie → fuera');
  check((await adminEmail(asAdmin('', 'http://localhost:8788/api/admin/orders'), { ADMIN_DEV: '1' })) === 'local@dev', 'sesión: ADMIN_DEV abre solo en localhost');
  check((await adminEmail(asAdmin(''), { ADMIN_DEV: '1' })) === null, 'sesión: ADMIN_DEV no abre en el sitio real');

  // 5 intentos por código
  await post(login, '/api/admin/login', { email: 'otra@example.com' });
  for (let i = 0; i < 5; i++) await post(verify, '/api/admin/verify', { email: 'otra@example.com', code: '999999' });
  r = await post(verify, '/api/admin/verify', { email: 'otra@example.com', code: '999999' });
  check(/Demasiados intentos/.test((await r.json()).error), 'login: después de 5 intentos el código se anula');
  // máximo de códigos por correo
  let last;
  for (let i = 0; i < 4; i++) last = await post(login, '/api/admin/login', { email: 'otra@example.com' });
  check(last.status === 429, 'login: no deja pedir códigos sin límite');
  r = await post(login, '/api/admin/login', { email: 'admin@example.com' }, { Origin: 'https://malo.example' });
  check(r.status === 403, 'login: otro sitio no puede pedir códigos');

  const ok = await adminMw({ request: asAdmin(cookie), env: aenv, next: async () => new Response('datos'), data: {} });
  check(ok.status === 200 && (await ok.text()) === 'datos', 'admin: con sesión pasa a la API');
  const no = await adminMw({ request: asAdmin(''), env: aenv, next: async () => new Response('secreto'), data: {} });
  check(no.status === 401 && !(await no.text()).includes('secreto'), 'admin: sin sesión la API responde 401');
  const open = await adminMw({ request: new Request(site + '/api/admin/login', { method: 'POST' }), env: aenv, next: async () => new Response('login'), data: {} });
  check((await open.text()) === 'login', 'admin: el login queda abierto');
}

// --- Golden Club (src/data/loyalty.ts) ---
{
  const L = await import(pathToFileURL('tools/out/loyalty.mjs').href + `?t=${Date.now()}`);
  check(L.club.niveles.map((n) => n.meta).join() === '4,7,9,12' && L.club.niveles.map((n) => n.nombre).join() === 'Masita,Migajita,Galletita,Golden', 'club: escalera Masita 4 · Migajita 7 · Galletita 9 · Golden 12');
  let s = L.addStamps({ nivel: 1, sellos: 0 }, 1 + L.club.cortesiaIniciales);
  check(s.nivel === 1 && s.sellos === 2 && !s.premios.length, 'club: cliente de antes = 1 pedido + 1 cortesía = 2 de 4');
  s = L.addStamps({ nivel: 1, sellos: 3 }, 1);
  check(s.nivel === 2 && s.sellos === 0 && s.premios[0].premio === 'box3', 'club: 4.º sello gana Box 3 y pasa a Migajita en 0');
  s = L.addStamps({ nivel: 2, sellos: 6 }, 1);
  check(s.nivel === 3 && s.premios[0].premio === 'box4', 'club: Migajita con 7 sellos gana Box 4');
  s = L.addStamps({ nivel: 4, sellos: 11 }, 1);
  check(s.nivel === 4 && s.sellos === 0 && s.premios[0].premio === 'party', 'club: Golden con 12 gana Party Box y se repite');
  s = L.addStamps({ nivel: 1, sellos: 0 }, 12);
  check(s.nivel === 3 && s.sellos === 1 && s.premios.length === 2, 'club: muchos sellos de golpe dan varios premios');
  check(L.removeStamp({ nivel: 2, sellos: 0 }).sellos === 0, 'club: quitar un sello nunca baja de 0');
  check(!L.hasCard('6624737694') && L.hasCard('6621112233'), 'club: el número del negocio no tiene tarjeta');
  check(L.isPremioCode('regalo-7kq2mx') && !L.isPremioCode('FIRSTBITE13'), 'club: reconoce los códigos de premio');
}

if (failures) process.exit(1);
