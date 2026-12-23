/**
 * Correos de un pedido entregado. Cada uno sale una sola vez por pedido y queda registrado en tarjeta_movs:
 *   gracias       (tipo 'correo')       entregado y pagado: agradece y muestra la tarjeta del Golden Club
 *   recordatorio  (tipo 'correo-pago')  entregado sin pagar: total y datos de transferencia
 * Los datos de transferencia NO van en el código (el repositorio es público): están en el secreto
 * DATOS_TRANSFERENCIA de Cloudflare, p. ej. "Banco: … | CLABE: … | A nombre de: …".
 */
import { business } from '../../src/data/menu';
import { tel10Of } from '../../src/data/loyalty';
import { cardUrl, cardView, getCard } from './club';
import { deliveredEmail, paymentEmail } from './emails';
import { walletReady, type WalletEnv } from './gwallet';
import { mailProvider, sendMails, type MailEnv } from './mailer';
import { getOrder, type D1Like, type Pedido } from './orders-db';

export type DeliveredEnv = MailEnv & WalletEnv & { ORDER_TO?: string; DRY_RUN?: string; DATOS_TRANSFERENCIA?: string };
export type DeliveredKind = 'gracias' | 'recordatorio';
const TIPO: Record<DeliveredKind, string> = { gracias: 'correo', recordatorio: 'correo-pago' };

/** Qué correo toca con este cambio del panel (o ninguno). */
export function mailFor(before: { estado: string; pagado: boolean }, now: { estado: string; pagado: boolean }): DeliveredKind | null {
  if (now.estado !== 'entregado') return null;
  if (now.pagado) return before.estado === 'entregado' && before.pagado ? null : 'gracias';
  return before.estado === 'entregado' ? null : 'recordatorio';
}

/**
 * "Banco: X | CLABE: Y" (o en renglones) → [['Banco', 'X'], ['CLABE', 'Y']]
 * "(Nombre de la persona)" se cambia por el nombre del cliente. Si no trae Concepto, se usa el folio.
 */
function bankRows(s = '', o: { nombre: string; folio: string }) {
  const rows = s
    .split(/[|\n]/)
    .map((l) => l.replace(/\([^)]*nombre[^)]*\)/gi, () => o.nombre.trim()).trim())
    .filter(Boolean)
    .map((l): [string, string] => {
      const i = l.indexOf(':');
      return i < 0 ? ['', l] : [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    });
  if (rows.length && !rows.some(([k]) => /^concepto$/i.test(k))) rows.push(['Concepto', o.folio]);
  return rows;
}

/** El panel deja deshacer durante 6 s: el correo espera un poco más por si fue un error. */
const UNDO_MS = 10_000;

/** Aparta el envío de este pedido. Regresa null si el correo ya había salido. */
const claim = (db: D1Like, tel10: string, folio: string, tipo: string) =>
  db
    .prepare(
      `INSERT INTO tarjeta_movs (tel10, fecha, tipo, folio, cambio, detalle)
       SELECT ?, ?, ?, ?, 0, 'pedido entregado'
       WHERE NOT EXISTS (SELECT 1 FROM tarjeta_movs WHERE tel10 = ? AND folio = ? AND tipo = ?)
       RETURNING id`,
    )
    .bind(tel10, new Date().toISOString(), tipo, folio, tel10, folio, tipo)
    .first<{ id: number }>();

export async function sendDelivered(env: DeliveredEnv, db: D1Like, folio: string, kind: DeliveredKind, origin: string, waitMs = UNDO_MS) {
  if (waitMs) await new Promise((r) => setTimeout(r, waitMs));
  const order = await getOrder(db, folio);
  if (order?.estado !== 'entregado' || !order.email) return null; // lo deshicieron
  if (order.pagado !== (kind === 'gracias')) return null; // el pago cambió mientras tanto
  const dry = env.DRY_RUN === '1';
  const fromEmail = env.MAIL_FROM || env.GMAIL_USER;
  if (!dry && (!mailProvider(env) || !fromEmail)) throw new Error('Falta configurar el correo.');

  const tel10 = tel10Of(order.telefono);
  const mail = kind === 'recordatorio' ? paymentEmail(order, origin, bankRows(env.DATOS_TRANSFERENCIA, order)) : await thanks(env, db, order, tel10, origin);

  const slot = await claim(db, tel10, folio, TIPO[kind]);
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

/** Lo manda otra vez aunque ya hubiera salido (se corrigió el correo del cliente y lo pidieron en el panel). */
export async function resendDelivered(env: DeliveredEnv, db: D1Like, folio: string, origin: string) {
  const o = await getOrder(db, folio);
  if (o?.estado !== 'entregado') return null;
  const kind: DeliveredKind = o.pagado ? 'gracias' : 'recordatorio';
  await db.prepare('DELETE FROM tarjeta_movs WHERE tel10 = ? AND folio = ? AND tipo = ?').bind(tel10Of(o.telefono), folio, TIPO[kind]).run();
  return sendDelivered(env, db, folio, kind, origin, 0);
}

async function thanks(env: DeliveredEnv, db: D1Like, order: Pedido, tel10: string, origin: string) {
  const card = await getCard(db, tel10);
  const view = card ? await cardView(db, card) : null;
  const { results: won } = await db
    .prepare(`SELECT detalle FROM tarjeta_movs WHERE tel10 = ? AND folio = ? AND tipo = 'premio'`)
    .bind(tel10, order.folio)
    .all<{ detalle: string }>();
  return deliveredEmail(
    order,
    origin,
    view && {
      ...view,
      url: cardUrl(origin, view.token),
      walletUrl: walletReady(env) ? `${origin}/api/club/google?t=${view.token}` : '',
      gano: view.premios.filter((p) => won.some((w) => w.detalle.endsWith(p.codigo))).map((p) => p.caja),
    },
  );
}
