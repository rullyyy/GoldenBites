/**
 * POST /api/discount — revisa un código antes de enviar el pedido, para mostrarle al
 * cliente su descuento. El pedido lo vuelve a revisar todo (functions/api/order.ts).
 * Body: { codigo, telefono, email }
 */
import { validateFor, type DiscountEnv } from '../_lib/discount-store';
import { checkPremio } from '../_lib/club';
import type { OrdersEnv } from '../_lib/orders-db';
import { isPremioCode } from '../../src/data/loyalty';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export const onRequestPost = async ({ request, env }: { request: Request; env: DiscountEnv & OrdersEnv }) => {
  let raw: any;
  try {
    raw = await request.json();
  } catch {
    return json({ ok: false, error: 'Solicitud inválida.' }, 400);
  }
  const codigo = str(raw?.codigo, 40);
  if (isPremioCode(codigo)) {
    const p = await checkPremio(env.GB_DB, codigo, str(raw?.telefono, 25));
    return p.ok ? json({ ok: true, codigo: p.premio.codigo, premio: p.nivel.premioNombre }) : json({ ok: false, error: p.error }, 422);
  }
  const r = await validateFor(env, str(raw?.codigo, 40), str(raw?.telefono, 25), str(raw?.email, 120));
  return r.ok ? json({ ok: true, codigo: r.d.code, pct: r.d.pct }) : json({ ok: false, error: r.error }, 422);
};
