/** GET /api/admin/metrics?from=AAAA-MM-DD&to=AAAA-MM-DD — números para la pestaña Métricas (sin rango = todo). */
import { metrics, type OrdersEnv } from '../../_lib/orders-db';
import { json } from '../../_lib/http';

export const onRequestGet = async ({ request, env }: { request: Request; env: OrdersEnv }) => {
  if (!env.GB_DB) return json({ ok: false, error: 'Falta conectar la base de datos (GB_DB).' }, 503);
  const q = new URL(request.url).searchParams;
  return json({ ok: true, ...(await metrics(env.GB_DB, { from: q.get('from') ?? undefined, to: q.get('to') ?? undefined })) });
};
