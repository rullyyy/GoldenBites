/**
 * GET   /api/admin/orders?vista=activos|sinpagar|todos|entregado|cancelado
 * GET   /api/admin/orders?from=AAAA-MM-DD&to=AAAA-MM-DD   (calendario)
 * PATCH /api/admin/orders?folio=GB-…   body: { estado?, pagado?, nota_admin? }
 *                                      { nombre?, telefono?, email?, direccion? }  corregir datos del cliente
 *                                      { reenviar: true }  manda otra vez el correo de un pedido entregado
 *
 * Golden Club: el sello se da al pasar el pedido a Entregado y se quita si sale de Entregado.
 * Correos (ver _lib/delivered.ts): entregado y pagado → gracias con su tarjeta; entregado sin pagar → recordatorio de pago.
 */
import { getOrder, listOrders, updateOrder, type OrdersEnv } from '../../_lib/orders-db';
import { cardView, getCard, stampOrder, unstampOrder } from '../../_lib/club';
import { contactChanges, editContact } from '../../_lib/edit-order';
import { mailFor, resendDelivered, sendDelivered, type DeliveredEnv } from '../../_lib/delivered';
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
  if (!before) return json({ ok: false, error: 'Ese pedido no existe.' }, 404);
  const origin = new URL(request.url).origin;
  const pushCard = async (tel10: string) => {
    const card = await getCard(db, tel10);
    if (!card) return;
    const push = pushUpdate(env, await cardView(db, card), origin).catch((e) => console.error('wallet push failed', e));
    if (waitUntil) waitUntil(push);
  };

  if (body?.reenviar === true) {
    const sent = await resendDelivered(env, db, folio, origin).catch((e) => (console.error('resend failed', folio, e), null));
    if (!sent) return json({ ok: false, error: 'No se pudo mandar el correo. Intenta de nuevo.' }, 502);
    return json({ ok: true, pedido: await getOrder(db, folio), ...(env.DRY_RUN === '1' ? { correo: sent } : {}) });
  }

  // datos del cliente: van solos, sin mezclarse con cambios de estado o pago
  if (['nombre', 'telefono', 'email', 'direccion'].some((k) => body?.[k] !== undefined)) {
    const ch = contactChanges(before, body);
    if (typeof ch === 'string') return json({ ok: false, error: ch }, 422);
    if (Object.keys(ch).length) {
      const tels = await editContact(db, before, ch);
      for (const t of tels) await pushCard(t).catch((e) => console.error('wallet push failed', e));
    }
    return json({ ok: true, pedido: await getOrder(db, folio) });
  }

  const r = await updateOrder(db, folio, body ?? {});
  if (typeof r === 'string') return json({ ok: false, error: r }, 422);
  if (!r) return json({ ok: false, error: 'Ese pedido no existe.' }, 404);

  // sello del Golden Club según el cambio de estado
  if (body?.estado && before.estado !== r.estado) {
    try {
      if (r.estado === 'entregado') await stampOrder(db, r);
      else if (before.estado === 'entregado') await unstampOrder(db, folio);
      await pushCard(tel10Of(r.telefono));
    } catch (e) {
      console.error('club update failed', folio, e);
    }
  }

  // el correo va después del sello, para que la tarjeta ya salga actualizada
  let correo: unknown;
  const kind = mailFor(before, r);
  if (kind) {
    const dry = env.DRY_RUN === '1';
    const send = sendDelivered(env, db, folio, kind, origin, dry || !waitUntil ? 0 : undefined).catch((e) => (console.error('delivered email failed', folio, e), null));
    if (waitUntil && !dry) waitUntil(send);
    else correo = await send;
  }
  return json({ ok: true, pedido: (await getOrder(db, folio)) ?? r, ...(env.DRY_RUN === '1' && correo ? { correo } : {}) });
};
