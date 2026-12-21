/**
 * GET   /api/admin/orders?vista=activos|todos|entregado|cancelado
 * GET   /api/admin/orders?from=AAAA-MM-DD&to=AAAA-MM-DD   (calendario)
 * PATCH /api/admin/orders?folio=GB-…   body: { estado?, pagado?, nota_admin? }
 */
import { listOrders, updateOrder, type OrdersEnv } from '../../_lib/orders-db';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

const noDb = () => json({ ok: false, error: 'Falta conectar la base de datos (GB_DB).' }, 503);

export const onRequestGet = async ({ request, env }: { request: Request; env: OrdersEnv }) => {
  if (!env.GB_DB) return noDb();
  const q = new URL(request.url).searchParams;
  const pedidos = await listOrders(env.GB_DB, { vista: q.get('vista') ?? undefined, from: q.get('from') ?? undefined, to: q.get('to') ?? undefined });
  return json({ ok: true, pedidos });
};

export const onRequestPatch = async ({ request, env }: { request: Request; env: OrdersEnv }) => {
  if (!env.GB_DB) return noDb();
  const folio = new URL(request.url).searchParams.get('folio') ?? '';
  if (!/^GB-[\w-]{4,20}$/.test(folio)) return json({ ok: false, error: 'Folio inválido.' }, 400);
  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Datos inválidos.' }, 400);
  }
  const r = await updateOrder(env.GB_DB, folio, body ?? {});
  if (typeof r === 'string') return json({ ok: false, error: r }, 422);
  if (!r) return json({ ok: false, error: 'Ese pedido no existe.' }, 404);
  return json({ ok: true, pedido: r });
};
