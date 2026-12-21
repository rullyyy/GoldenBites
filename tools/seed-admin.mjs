// Crea pedidos de ejemplo en la base LOCAL para probar el panel /admin.
// Requiere `npx wrangler pages dev dist --port 8788` corriendo con DRY_RUN=1 en .dev.vars (no manda correos).
// Uso: node tools/seed-admin.mjs [http://localhost:8788]
const base = process.argv[2] ?? 'http://localhost:8788';
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const start = '2027-01-04';

const people = [
  ['Ana López', '6621112233', 'ana@example.com'],
  ['Luis Romero', '6624445566', 'luis@example.com'],
  ['Sofía Valdez', '6627778899', 'sofia@example.com'],
  ['Carlos Ibarra', '6620001122', 'carlos@example.com'],
];
const orders = [
  [0, 0, '10:00', 'Pick-up', [{ kind: 'box', boxId: 'box6', cookies: ['nutella', 'nutella', 'ferrero', 'chispas', 'chispas', 'pistache'] }], 'Es para regalo, ¿le ponen moño?'],
  [1, 0, '16:30', 'A domicilio', [{ kind: 'box', boxId: 'box4', cookies: ['red-velvet', 'red-velvet', 'smores', 'bday'] }], ''],
  [2, 0, '', 'Pick-up', [{ kind: 'box', boxId: 'box2', cookies: ['reeses', 'nutella'] }], ''],
  [0, 2, '12:00', 'A domicilio', [{ kind: 'box', boxId: 'party', cookies: Array(12).fill('chispas').map((c, i) => (i % 3 ? c : 'nutella')) }], 'Cumpleaños de mi hija'],
  [3, 3, '18:00', 'Pick-up', [{ kind: 'loose', cookies: ['ferrero', 'ferrero', 'pistache'] }], ''],
  [1, 5, '11:30', 'Pick-up', [{ kind: 'box', boxId: 'box6', cookies: ['bday', 'bday', 'bday', 'smores', 'smores', 'reeses'] }], ''],
];

for (const [who, day, hora, entrega, items, notas] of orders) {
  const [nombre, telefono, email] = people[who];
  const body = {
    token: 'test',
    items,
    customer: {
      nombre,
      telefono,
      email,
      entrega,
      ...(entrega === 'A domicilio' ? { lat: '29.0950', lng: '-110.9970', direccion: 'Reforma 150, Centro (portón café)' } : {}),
      fecha: addDays(start, day),
      hora,
      pago: who % 2 ? 'Efectivo' : 'Transferencia',
      notas,
    },
  };
  const res = await fetch(`${base}/api/order`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json();
  console.log(res.status, out.folio ?? out.error, nombre, body.customer.fecha);
}
