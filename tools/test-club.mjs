// Prueba local de entregas y Golden Club con una base SQLite en memoria (mismas tablas que en Cloudflare).
// No manda correos: con DRY_RUN=1 regresa su contenido, y el envío real se prueba con un fetch falso.
// Uso: node tools/test-club.mjs
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

mkdirSync('tools/out', { recursive: true });
await build({
  entryPoints: { 'c-orders': 'functions/api/admin/orders.ts', 'c-club': 'functions/api/club/index.ts', 'c-admin': 'functions/api/admin/club.ts', 'c-delivered': 'functions/_lib/delivered.ts' },
  bundle: true, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], outdir: 'tools/out', outExtension: { '.js': '.mjs' }, logLevel: 'error',
  plugins: [{ name: 'stub-cloudflare', setup(b) {
    b.onResolve({ filter: /^cloudflare:sockets$/ }, () => ({ path: 'stub', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const connect = () => { throw new Error("no sockets in test") };' }));
  } }],
});
const load = (n) => import(pathToFileURL(`tools/out/${n}.mjs`).href + `?t=${Date.now()}`);
const [orders, club, admin, delivered] = await Promise.all(['c-orders', 'c-club', 'c-admin', 'c-delivered'].map(load));

let failures = 0;
const check = (ok, label) => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
};

const sql = new DatabaseSync(':memory:');
for (const f of ['0001_pedidos', '0002_golden_club']) sql.exec(readFileSync(`migrations/${f}.sql`, 'utf8'));
const db = {
  prepare: (q) => ({
    bind: (...v) => ({
      run: async () => sql.prepare(q).run(...v),
      all: async () => ({ results: sql.prepare(q).all(...v) }),
      first: async () => sql.prepare(q).get(...v) ?? null,
    }),
  }),
  batch: async (list) => { for (const s of list) await s.run(); },
};
const kv = () => {
  const m = new Map();
  return { get: async (k) => m.get(k) ?? null, put: async (k, v) => void m.set(k, v) };
};
const site = 'https://goldenbites.pages.dev';
const env = { GB_DB: db, GB_DESCUENTOS: kv(), DRY_RUN: '1' };
const TOKEN = 'abcdefghjkmnpqrstuvw22';
const card = (tel, token, nombre, nivel, sellos) => sql.prepare('INSERT INTO tarjetas VALUES (?,?,?,?,?,?,?,?,?)').run(tel, token, nombre, 'ana.lopez@example.com', nivel, sellos, sellos, 'x', 'x');
const order = (folio, tel, estado, pagado = 0, sellado = 0) =>
  sql.prepare(`INSERT INTO pedidos (folio, creado, estado, pagado, nombre, telefono, tel10, email, entrega, fecha, pago, subtotal, total, items, sellado) VALUES (?, 'x', ?, ?, 'Ana <b>López', ?, ?, 'ana.lopez@example.com', 'Pick-up', '2027-01-04', 'Efectivo', 100, 100, '[]', ?)`).run(folio, estado, pagado, tel, tel, sellado);
const patch = async (folio, body, e = env, extra = {}) => (await orders.onRequestPatch({ request: new Request(`${site}/api/admin/orders?folio=${folio}`, { method: 'PATCH', body: JSON.stringify(body) }), env: e, ...extra })).json();

// --- correo al entregar ---
card('6621112233', TOKEN, 'Ana López', 1, 2);
order('GB-TEST-0001', '6621112233', 'listo', 1);
let r = await patch('GB-TEST-0001', { estado: 'entregado' });
check(r.ok && r.correo?.to === 'ana.lopez@example.com', 'entregar: sale el correo al cliente');
check(/Llevas 3 de 4 sellos/.test(r.correo.text) && /Te falta 1 sello para tu Box 3/.test(r.correo.text), 'entregar: el correo ya trae el sello nuevo');
check(r.correo.html.includes(`${site}/tarjeta/?t=${TOKEN}`) && !r.correo.html.includes('Google Wallet'), 'entregar: enlace a la tarjeta; sin Wallet si no está configurado');
check(!r.correo.html.includes('<b>López'), 'entregar: el nombre va escapado');
check(r.pedido.correo_entrega === 1, 'entregar: el panel sabe que ya se mandó');
await patch('GB-TEST-0001', { estado: 'listo' });
r = await patch('GB-TEST-0001', { estado: 'entregado' });
check(!r.correo && r.pedido.club_sellos === 3, 'entregar otra vez: no repite el correo ni el sello');
await patch('GB-TEST-0001', { pagado: false });
r = await patch('GB-TEST-0001', { pagado: true });
check(!r.correo, 'quitar y volver a poner pagado: no repite el correo');

// --- entregado sin pagar ---
sql.prepare("INSERT INTO tarjetas VALUES ('6627778899','abcdefghjkmnpqrstuvw33','Sofía','sofia@example.com',1,0,0,'x','x')").run();
order('GB-TEST-0010', '6627778899', 'listo');
const bank = { ...env, DATOS_TRANSFERENCIA: 'Banco: Banco de Prueba | CLABE: 000000000000000000 | A nombre de: Persona <Prueba>' };
r = await patch('GB-TEST-0010', { estado: 'entregado' }, bank);
writeFileSync('tools/out/recordatorio-pago.html', r.correo.html);
check(/pago pendiente de \$100/.test(r.correo.subject) && /CLABE: 000000000000000000/.test(r.correo.text) && /Concepto: GB-TEST-0010/.test(r.correo.text), 'sin pagar: recordatorio con total, datos y concepto');
check(!/Golden Club/.test(r.correo.text) && !r.correo.html.includes('<Prueba>') && r.pedido.correo_pago === 1 && r.pedido.correo_entrega === 0, 'sin pagar: todavía no sale el de gracias');
r = await patch('GB-TEST-0010', { pagado: true }, bank);
check(/Gracias por tu compra/.test(r.correo?.subject) && /Llevas 1 de 4 sellos/.test(r.correo.text), 'al marcarlo pagado: sale el de gracias con su tarjeta');
order('GB-TEST-0012', '6624737694', 'listo');
r = await patch('GB-TEST-0012', { estado: 'entregado' }, { ...env, DATOS_TRANSFERENCIA: 'Banco: Prueba | Tarjeta: 0000 | A nombre de: Prueba | Concepto: Pedido de (Nombre de la persona)' });
check(r.correo.text.includes('Concepto: Pedido de Ana <b>López\n') && r.correo.text.match(/Concepto/g).length === 1 && !r.correo.html.includes('<b>López') && r.correo.html.includes('Tarjeta'), 'concepto propio: lleva el nombre del cliente y no se repite');
order('GB-TEST-0011', '6624737694', 'listo');
r = await patch('GB-TEST-0011', { pagado: true });
check(!r.correo, 'pagado sin entregar: no manda correo');
await patch('GB-TEST-0011', { pagado: false });
r = await patch('GB-TEST-0011', { estado: 'entregado' });
check(/WhatsApp/.test(r.correo.text) && !/CLABE/.test(r.correo.text), 'sin datos de transferencia configurados: pide escribir por WhatsApp');
sql.exec("DELETE FROM tarjetas WHERE tel10 = '6627778899'");

order('GB-TEST-0002', '6621112233', 'listo', 1);
r = await patch('GB-TEST-0002', { estado: 'entregado' }, { ...env, GOOGLE_WALLET_ISSUER_ID: '1', GOOGLE_WALLET_SA: '{}' });
writeFileSync('tools/out/entregado-premio.html', r.correo.html);
check(/Ganaste tu Box 3/.test(r.correo.subject) && /REGALO-[A-Z0-9]{6}/.test(r.correo.text), 'entregar: si completó el nivel, avisa del premio con su código');
check(r.correo.html.includes(`/api/club/google?t=${TOKEN}`), 'entregar: botón de Google Wallet');
order('GB-TEST-0003', '6624737694', 'listo', 1);
r = await patch('GB-TEST-0003', { estado: 'entregado' });
check(r.correo && !/Golden Club/.test(r.correo.text), 'entregar: sin tarjeta, solo agradece');

// --- envío real, con el proveedor falso ---
const realFetch = globalThis.fetch;
const sent = [];
let status = 500;
globalThis.fetch = async (url, init) => (sent.push(JSON.parse(init.body)), new Response('{}', { status }));
const live = { ...env, DRY_RUN: '', BREVO_API_KEY: 'x', MAIL_FROM: 'pedidos@example.com', ORDER_TO: 'buzon@example.com' };
order('GB-TEST-0004', '6621112233', 'entregado', 1, 1);
const err = console.error;
console.error = () => {};
await delivered.sendDelivered(live, db, 'GB-TEST-0004', 'gracias', site, 0).catch(() => null);
console.error = err;
status = 201;
await delivered.sendDelivered(live, db, 'GB-TEST-0004', 'gracias', site, 0);
await delivered.sendDelivered(live, db, 'GB-TEST-0004', 'gracias', site, 0);
check(sent.length === 2 && sent[1].to[0].email === 'ana.lopez@example.com' && sent[1].replyTo.email === 'buzon@example.com', 'envío: si falla se puede reintentar; si salió, no se repite');
order('GB-TEST-0005', '6621112233', 'listo', 1, 1);
const bg = [];
r = await patch('GB-TEST-0005', { estado: 'entregado' }, live, { waitUntil: (p) => bg.push(p) });
await patch('GB-TEST-0005', { estado: 'listo' }, live, { waitUntil: (p) => bg.push(p) }); // Deshacer
await Promise.all(bg); // espera los 10 s de verdad
check(sent.length === 2 && r.ok, 'envío: si se deshace a tiempo, el correo no sale');
globalThis.fetch = realFetch;

// --- tarjeta con el celular ---
const post = async (body, headers = {}, e = env) => {
  const res = await club.onRequestPost({ request: new Request(`${site}/api/club`, { method: 'POST', body: JSON.stringify(body), headers }), env: e });
  return { status: res.status, raw: await res.clone().text(), body: await res.json() };
};
r = await post({ telefono: '+52 662 111 2233' });
check(r.status === 200 && r.body.nombre === 'Ana' && r.body.premios.length === 1, 'celular: enseña la tarjeta');
check(!r.raw.includes(TOKEN) && !/REGALO-/.test(r.raw) && !r.raw.includes('ana.lopez') && r.body.correo === 'a•••@example.com', 'celular: sin enlace personal, código de premio ni correo completo');
check((await post({ telefono: '6620000000' })).status === 404 && (await post({ telefono: '6624737694' })).status === 404, 'celular: sin tarjeta → 404');
check((await post({ telefono: '123' })).status === 422, 'celular: incompleto → 422');
check((await post({ telefono: '6621112233' }, { Origin: 'https://malo.example' })).status === 403, 'celular: otro sitio no puede consultar');
r = await post({ telefono: '6621112233', enviar: true });
check(r.status === 200 && r.body.mail.text.includes(TOKEN), 'enlace por correo: lleva la tarjeta completa');
await post({ telefono: '6621112233', enviar: true });
check((await post({ telefono: '6621112233', enviar: true })).status === 429, 'enlace por correo: no se puede pedir sin límite');
const env2 = { ...env, GB_DESCUENTOS: kv() };
let last;
for (let i = 0; i < 16; i++) last = await post({ telefono: '6620000000' }, { 'CF-Connecting-IP': '1.2.3.4' }, env2);
check(last.status === 429 && (await post({ telefono: '6621112233' }, { 'CF-Connecting-IP': '5.6.7.8' }, env2)).status === 200, 'celular: después de 15 intentos se frena a esa persona, no a las demás');

// --- panel ---
order('GB-TEST-0006', '6621112233', 'cancelado');
order('GB-TEST-0007', '6621112233', 'nuevo');
const vista = async (v) => (await (await orders.onRequestGet({ request: new Request(`${site}/api/admin/orders?vista=${v}`), env })).json()).pedidos.map((p) => p.folio);
const debe = await vista('sinpagar');
check(debe.includes('GB-TEST-0011') && debe.includes('GB-TEST-0007') && !debe.includes('GB-TEST-0001') && !debe.includes('GB-TEST-0006'), 'sin pagar: entregados y pendientes, sin pagados ni cancelados');
check(!(await vista('activos')).includes('GB-TEST-0002'), 'por hacer: sigue igual');
r = await (await admin.onRequestGet({ env })).json();
check(r.ok && r.tarjetas.length === 1 && r.tarjetas[0].premios === 1 && r.tarjetas[0].pedidos === 5, 'panel: lista de tarjetas con premios y pedidos');

// --- corregir datos del cliente ---
const one = (q, ...v) => sql.prepare(q).get(...v);
order('GB-EDIT-0001', '6624737694', 'entregado', 1);
sql.exec("UPDATE pedidos SET email = '' WHERE folio = 'GB-EDIT-0001'");
r = await patch('GB-EDIT-0001', { telefono: '662 500 0001', email: ' Nuevo@Example.com ' });
check(r.ok && r.pedido.email === 'nuevo@example.com' && r.pedido.club_sellos === 1 && !r.correo, 'editar: número nuevo en un entregado → tarjeta con su sello, sin mandar correo solo');
r = await patch('GB-EDIT-0001', { reenviar: true });
check(r.correo?.to === 'nuevo@example.com' && r.pedido.correo_entrega === 1, 'editar: el correo se manda al nuevo cuando lo piden');
const tok = one("SELECT token FROM tarjetas WHERE tel10 = '6625000001'").token;
r = await patch('GB-EDIT-0001', { telefono: '6625000002', email: 'otro@example.com', nombre: 'Nora' });
const moved = one("SELECT * FROM tarjetas WHERE tel10 = '6625000002'");
check(moved.token === tok && moved.sellos === 1 && moved.email === 'otro@example.com' && moved.nombre === 'Nora' && !one("SELECT 1 x FROM tarjetas WHERE tel10 = '6625000001'") && r.pedido.correo_entrega === 1, 'editar: número mal escrito → misma tarjeta y enlace, con los datos corregidos');
const antes = one("SELECT total FROM tarjetas WHERE tel10 = '6621112233'").total;
r = await patch('GB-EDIT-0001', { telefono: '6621112233' });
check(one("SELECT total FROM tarjetas WHERE tel10 = '6621112233'").total === antes + 1 && one("SELECT sellos FROM tarjetas WHERE tel10 = '6625000002'").sellos === 0, 'editar: si el otro celular ya tiene tarjeta, solo se mueve el sello');
check(one("SELECT email FROM tarjetas WHERE tel10 = '6621112233'").email === 'ana.lopez@example.com' && r.pedido.correo_entrega === 1, 'editar: no pisa los datos de la otra tarjeta');
check(!(await patch('GB-EDIT-0001', { email: 'malo' })).ok && !(await patch('GB-EDIT-0001', { telefono: '123' })).ok && !(await patch('GB-EDIT-0001', { nombre: '' })).ok && !(await patch('GB-EDIT-0001', { direccion: 'Calle 1 #2' })).ok, 'editar: rechaza datos inválidos');
order('GB-EDIT-0002', '6625000003', 'nuevo');
r = await patch('GB-EDIT-0002', { telefono: '6625000004' });
check(r.pedido.club_sellos === 0 && !(await patch('GB-EDIT-0002', { reenviar: true })).ok, 'editar: sin entregar no da sello ni manda correo');

if (failures) process.exit(1);
