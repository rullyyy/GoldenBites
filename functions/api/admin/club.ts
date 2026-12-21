/** POST /api/admin/club — da tarjeta a los clientes que ya habían pedido (sellos + cortesía). Se puede repetir sin duplicar. */
import { backfill } from '../../_lib/club';
import type { OrdersEnv } from '../../_lib/orders-db';
import { json } from '../../_lib/http';

export const onRequestPost = async ({ env }: { env: OrdersEnv }) => {
  if (!env.GB_DB) return json({ ok: false, error: 'Falta conectar la base de datos (GB_DB).' }, 503);
  const clientes = await backfill(env.GB_DB);
  return json({ ok: true, clientes });
};
