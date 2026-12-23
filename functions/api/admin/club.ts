/**
 * GET  /api/admin/club — todas las tarjetas del Golden Club (pestaña Tarjetas).
 * POST /api/admin/club — da tarjeta a los clientes que ya habían pedido (sellos + cortesía). Se puede repetir sin duplicar.
 */
import { backfill, listCards } from '../../_lib/club';
import type { OrdersEnv } from '../../_lib/orders-db';
import { json } from '../../_lib/http';

const noDb = () => json({ ok: false, error: 'Falta conectar la base de datos (GB_DB).' }, 503);

export const onRequestGet = async ({ env }: { env: OrdersEnv }) => {
  if (!env.GB_DB) return noDb();
  return json({ ok: true, tarjetas: await listCards(env.GB_DB) });
};

export const onRequestPost = async ({ env }: { env: OrdersEnv }) => {
  if (!env.GB_DB) return noDb();
  return json({ ok: true, ...(await backfill(env.GB_DB)) });
};
