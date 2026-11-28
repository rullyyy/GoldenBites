// Prueba de functions/_middleware.ts (redirección al dominio). Uso: node tools/test-middleware.mjs
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
const out = 'tools/out/mw.mjs';
await build({ entryPoints: ['functions/_middleware.ts'], bundle: true, format: 'esm', platform: 'neutral', outfile: out, logLevel: 'error' });
const { onRequest } = await import(pathToFileURL(out).href);
const next = async () => new Response('sitio', { status: 200 });
for (const [u, m] of [
  ['https://goldenbites.pages.dev/pedido?sabor=nutella#caja', 'GET'],
  ['https://www.goldenbiteshmo.com/', 'GET'],
  ['https://goldenbiteshmo.com/pedido', 'GET'],
  ['https://goldenbites.pages.dev/api/order', 'POST'],
  ['https://abc123.goldenbites.pages.dev/', 'GET'],
]) {
  const r = await onRequest({ request: new Request(u, { method: m }), next });
  console.log(m, u, '→', r.status, r.headers.get('location') ?? '(sin redirección)');
}
