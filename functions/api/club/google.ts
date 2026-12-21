/** GET /api/club/google?t=TOKEN — manda a "Guardar en Google Wallet" con esta tarjeta. */
import { cardView, getCardByToken } from '../../_lib/club';
import { saveUrl, walletReady, type WalletEnv } from '../../_lib/gwallet';
import type { OrdersEnv } from '../../_lib/orders-db';

export const onRequestGet = async ({ request, env }: { request: Request; env: OrdersEnv & WalletEnv }) => {
  const url = new URL(request.url);
  const token = url.searchParams.get('t') ?? '';
  if (!env.GB_DB || !walletReady(env)) return Response.redirect(`${url.origin}/tarjeta/?t=${token}`, 302);
  const card = await getCardByToken(env.GB_DB, token);
  if (!card) return new Response('No encontramos esta tarjeta.', { status: 404 });
  return Response.redirect(await saveUrl(env, await cardView(env.GB_DB, card), url.origin), 302);
};
