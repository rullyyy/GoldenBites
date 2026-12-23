/**
 * GET   /api/admin/orders?vista=activos|sinpagar|todos|entregado|cancelado
 * GET   /api/admin/orders?from=AAAA-MM-DD&to=AAAA-MM-DD   (calendario)
 * PATCH /api/admin/orders?folio=GB-…   body: { estado?, pagado?, nota_admin? }
 *
 * Golden Club: el sello se da al pasar el pedido a Entregado y se quita si sale de Entregado.
 * Al entregar también sale el correo de agradecimiento con su tarjeta (una vez por pedido, ver _lib/delivered.ts).
 */
import { getOrder, listOrders, updateOrder, type OrdersEnv } from '../../_lib/orders-db';
import { cardView, getCard, stampOrder, unstampOrder } from '../../_lib/club';
import { sendDelivered, type DeliveredEnv } from '../../_lib/delivered';
import { pushUpdate } from '../../_lib/gwallet';
import { tel10Of } from '../../../src/data/loyalty';
import { json } from '../../_lib/http';

type Env = OrdersEnv & DeliveredEnv;
type Ctx = { request: Request; env: Env; waitUntil?: (p: Promise<unknown>) => void };

const noDb = () => json({ ok: false, error: 'Falta conectar la base de datos (GB_DB).' }, 503);

export const onRequestGet = async ({ request, env }: Ctx) => {
  if (!env.GB_DB) return noDb();
  const q = new URL(request.url).searchParams;
  const pedidos = await listOrders(env.GB_DB, { vista: q.get('vista') ?? undefined, from: q.get('from') ?? undefined, to: q.get('to') ?? undefined });
  return json({ ok: true, pedidos });
};

export const onRequestPatch = async ({ request, env, waitUntil }: Ctx) => {
  const db = env.GB_DB;
  if (!db) return noDb();
  const folio = new URL(request.url).searchParams.get('folio') ?? '';
  if (!/^GB-[\w-]{4,20}$/.test(folio)) return json({ ok: false, error: 'Folio inválido.' }, 400);
  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Datos inválidos.' }, 400);
  }
  const before = await getOrder(db, folio);
  const r = await updateOrder(db, folio, body ?? {});
  if (typeof r === 'string') return json({ ok: false, error: r }, 422);
  if (!r || !before) return json({ ok: false, error: 'Ese pedido no existe.' }, 404);

  const origin = new URL(request.url).origin;
  // sello del Golden Club según el cambio de estado
  if (body?.estado && before.estado !== r.estado) {
    try {
      if (r.estado === 'entregado') await stampOrder(db, r);
      else if (before.estado === 'entregado') await unstampOrder(db, folio);
      const card = await getCard(db, tel10Of(r.telefono));
      if (card) {
        const push = pushUpdate(env, await cardView(db, card), origin).catch((e) => console.error('wallet push failed', e));
        if (waitUntil) waitUntil(push);
      }
    } catch (e) {
      console.error('club update failed', folio, e);
    }
  }

  // correo de agradecimiento: va después del sello, para que la tarjeta ya salga actualizada
  let correo: unknown;
  if (r.estado === 'entregado' && before.estado !== 'entregado') {
    const dry = env.DRY_RUN === '1';
    const send = sendDelivered(env, db, folio, origin, dry || !waitUntil ? 0 : undefined).catch((e) => (console.error('delivered email failed', folio, e), null));
    if (waitUntil && !dry) waitUntil(send);
    else correo = await send;
  }
  return json({ ok: true, pedido: (await getOrder(db, folio)) ?? r, ...(env.DRY_RUN === '1' && correo ? { correo } : {}) });
};
