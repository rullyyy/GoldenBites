/**
 * GET  /api/club?t=TOKEN — lo que muestra la tarjeta del Golden Club (sin datos de contacto).
 * POST /api/club { telefono } — la tarjeta de ese celular, en versión limitada: sellos y nivel, pero sin
 *      el enlace personal ni los códigos de premio (cualquiera puede saber el celular de otra persona).
 * POST /api/club { telefono, enviar: true } — manda el enlace personal al correo de la tarjeta.
 */
import { business } from '../../../src/data/menu';
import { hasCard, tel10Of } from '../../../src/data/loyalty';
import { cardUrl, cardView, getCard, getCardByToken } from '../../_lib/club';
import { cardLinkEmail } from '../../_lib/emails';
import { walletReady, type WalletEnv } from '../../_lib/gwallet';
import { json, sameOrigin } from '../../_lib/http';
import { clientKey, tooMany, type LimitKV } from '../../_lib/limit';
import { mailProvider, sendMails, type MailEnv } from '../../_lib/mailer';
import type { OrdersEnv } from '../../_lib/orders-db';

type Env = OrdersEnv & WalletEnv & MailEnv & { GB_DESCUENTOS?: LimitKV; ORDER_TO?: string; DRY_RUN?: string };

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const fail = (error: string, status: number) => json({ ok: false, error }, status, headers);
/** ana.lopez@gmail.com → a•••@gmail.com */
const maskEmail = (e: string) => e.replace(/^(.)[^@]*/, '$1•••');

export const onRequestGet = async ({ request, env }: { request: Request; env: Env }) => {
  if (!env.GB_DB) return fail('La tarjeta no está disponible en este momento.', 503);
  const card = await getCardByToken(env.GB_DB, new URL(request.url).searchParams.get('t') ?? '');
  if (!card) return fail('No encontramos esta tarjeta.', 404);
  return json({ ok: true, ...(await cardView(env.GB_DB, card)), googleWallet: walletReady(env) }, 200, headers);
};

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  if (!env.GB_DB) return fail('La tarjeta no está disponible en este momento.', 503);
  if (!sameOrigin(request)) return fail('Solicitud inválida.', 403);
  const body = (await request.json().catch(() => null)) as { telefono?: unknown; enviar?: unknown } | null;
  const tel10 = tel10Of(typeof body?.telefono === 'string' ? body.telefono.slice(0, 25) : '');
  if (tel10.length !== 10) return fail('Escribe tu celular a 10 dígitos.', 422);
  if (await tooMany(env.GB_DESCUENTOS, `club:ip:${clientKey(request)}`, 15)) return fail('Demasiados intentos. Espera 10 minutos y prueba otra vez.', 429);

  const card = hasCard(tel10) ? await getCard(env.GB_DB, tel10) : null;
  if (!card) return fail('Aún no hay una tarjeta con ese celular. Se crea sola con tu primer pedido.', 404);

  if (body?.enviar !== true) {
    const v = await cardView(env.GB_DB, card);
    return json(
      { ok: true, ...v, token: '', premios: v.premios.map((p) => ({ codigo: '', caja: p.caja })), googleWallet: false, limitada: true, correo: card.email ? maskEmail(card.email) : '' },
      200,
      headers,
    );
  }

  if (!card.email) return fail('Esa tarjeta no tiene correo. Escríbenos por WhatsApp.', 422);
  if (await tooMany(env.GB_DESCUENTOS, `club:mail:${tel10}`, 2)) return fail('Ya te la mandamos hace poco. Revisa también tu carpeta de spam.', 429);
  const mail = cardLinkEmail(card.nombre, cardUrl(new URL(request.url).origin, card.token), new URL(request.url).origin);
  if (env.DRY_RUN === '1') return json({ ok: true, correo: maskEmail(card.email), dryRun: true, mail }, 200, headers);
  const fromEmail = env.MAIL_FROM || env.GMAIL_USER;
  if (!mailProvider(env) || !fromEmail) return fail('Falta configurar el correo.', 500);
  const [sent] = await sendMails(env, { name: business.name, email: fromEmail }, [
    { to: { name: card.nombre, email: card.email }, reply: { name: business.name, email: env.ORDER_TO || fromEmail }, ...mail },
  ]).catch((e) => (console.error('card link email failed', e), [false]));
  return sent ? json({ ok: true, correo: maskEmail(card.email) }, 200, headers) : fail('No pudimos mandar el correo. Intenta de nuevo.', 502);
};
