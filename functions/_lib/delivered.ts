/**
 * Correo de "pedido entregado": agradece la compra y muestra cómo quedó la tarjeta del Golden Club.
 * Sale una sola vez por pedido. El registro queda en tarjeta_movs (tipo 'correo').
 */
import { business } from '../../src/data/menu';
import { tel10Of } from '../../src/data/loyalty';
import { cardUrl, cardView, getCard } from './club';
import { deliveredEmail } from './emails';
import { walletReady, type WalletEnv } from './gwallet';
import { mailProvider, sendMails, type MailEnv } from './mailer';
import { getOrder, type D1Like } from './orders-db';

export type DeliveredEnv = MailEnv & WalletEnv & { ORDER_TO?: string; DRY_RUN?: string };

/** El panel deja deshacer durante 6 s: el correo espera un poco más por si fue un error. */
const UNDO_MS = 10_000;

/** Aparta el envío de este pedido. Regresa null si el correo ya había salido. */
const claim = (db: D1Like, tel10: string, folio: string) =>
  db
    .prepare(
      `INSERT INTO tarjeta_movs (tel10, fecha, tipo, folio, cambio, detalle)
       SELECT ?, ?, 'correo', ?, 0, 'pedido entregado'
       WHERE NOT EXISTS (SELECT 1 FROM tarjeta_movs WHERE tel10 = ? AND folio = ? AND tipo = 'correo')
       RETURNING id`,
    )
    .bind(tel10, new Date().toISOString(), folio, tel10, folio)
    .first<{ id: number }>();

export async function sendDelivered(env: DeliveredEnv, db: D1Like, folio: string, origin: string, waitMs = UNDO_MS) {
  if (waitMs) await new Promise((r) => setTimeout(r, waitMs));
  const order = await getOrder(db, folio);
  if (order?.estado !== 'entregado' || !order.email) return null; // lo deshicieron
  const dry = env.DRY_RUN === '1';
  const fromEmail = env.MAIL_FROM || env.GMAIL_USER;
  if (!dry && (!mailProvider(env) || !fromEmail)) throw new Error('Falta configurar el correo.');

  const tel10 = tel10Of(order.telefono);
  const card = await getCard(db, tel10);
  const view = card ? await cardView(db, card) : null;
  const { results: won } = await db
    .prepare(`SELECT detalle FROM tarjeta_movs WHERE tel10 = ? AND folio = ? AND tipo = 'premio'`)
    .bind(tel10, folio)
    .all<{ detalle: string }>();
  const mail = deliveredEmail(
    order,
    origin,
    view && {
      ...view,
      url: cardUrl(origin, view.token),
      walletUrl: walletReady(env) ? `${origin}/api/club/google?t=${view.token}` : '',
      gano: view.premios.filter((p) => won.some((w) => w.detalle.endsWith(p.codigo))).map((p) => p.caja),
    },
  );

  const slot = await claim(db, tel10, folio);
  if (!slot) return null; // ya se le había mandado
  if (dry) return { to: order.email, ...mail };
  const release = () => db.prepare('DELETE FROM tarjeta_movs WHERE id = ?').bind(slot.id).run();
  try {
    const [ok] = await sendMails(env, { name: business.name, email: fromEmail! }, [
      { to: { name: order.nombre, email: order.email }, reply: { name: business.name, email: env.ORDER_TO || fromEmail! }, ...mail },
    ]);
    if (!ok) throw new Error('el proveedor de correo lo rechazó');
  } catch (e) {
    await release();
    throw e;
  }
  return { to: order.email, ...mail };
}
