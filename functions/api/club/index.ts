/** GET /api/club?t=TOKEN — lo que muestra la tarjeta del Golden Club (sin datos de contacto). */
import { cardView, getCardByToken } from '../../_lib/club';
import { walletReady, type WalletEnv } from '../../_lib/gwallet';
import type { OrdersEnv } from '../../_lib/orders-db';
import { json } from '../../_lib/http';

export const onRequestGet = async ({ request, env }: { request: Request; env: OrdersEnv & WalletEnv }) => {
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
  if (!env.GB_DB) return json({ ok: false, error: 'La tarjeta no está disponible en este momento.' }, 503, headers);
  const card = await getCardByToken(env.GB_DB, new URL(request.url).searchParams.get('t') ?? '');
  if (!card) return json({ ok: false, error: 'No encontramos esta tarjeta.' }, 404, headers);
  return json({ ok: true, ...(await cardView(env.GB_DB, card)), googleWallet: walletReady(env) }, 200, headers);
};
