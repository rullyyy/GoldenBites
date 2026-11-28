// Prueba local de functions/api/order.ts sin Cloudflare: la empaqueta con esbuild y la
// ejecuta en Node con DRY_RUN=1 (no manda correos). Guarda las vistas previas en tools/out/.
// Uso: node tools/test-order.mjs
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

mkdirSync('tools/out', { recursive: true });
await build({
  entryPoints: ['functions/api/order.ts'],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  outfile: 'tools/out/order.mjs',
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
check(near.body.owner.html.includes('google.com/maps/search/?api=1&query=29.095,-110.997'), 'owner email has Google Maps button');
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
  const brevoEnv = { TURNSTILE_SECRET: env.TURNSTILE_SECRET, BREVO_API_KEY: 'test-key', MAIL_FROM: 'goldenbites.hmo@gmail.com' };
  const res = await onRequestPost({
    request: new Request('https://goldenbites.pages.dev/api/order', { method: 'POST', body: JSON.stringify(good) }),
    env: brevoEnv,
  });
  const out = await res.json();
  check(res.status === 200 && out.ok, `brevo: pedido aceptado → ${res.status}`);
  check(sent.length === 2, `brevo: 2 correos enviados → ${sent.length}`);
  check(sent[0]?.body.to[0].email === 'goldenbites.hmo@gmail.com' && sent[0]?.body.replyTo.email === 'cliente@example.com', 'brevo: pedido a ti, responder va al cliente');
  check(sent[1]?.body.to[0].email === 'cliente@example.com', 'brevo: confirmación al cliente');
  check(sent.every((s) => s.key === 'test-key' && s.body.sender.email === 'goldenbites.hmo@gmail.com'), 'brevo: clave y remitente correctos');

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

if (failures) process.exit(1);
