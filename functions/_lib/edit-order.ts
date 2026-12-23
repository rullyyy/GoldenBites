/**
 * Corregir desde el panel los datos del cliente en un pedido: nombre, teléfono, correo y dirección.
 * El teléfono es la llave del Golden Club, así que al cambiarlo el sello del pedido se va con él.
 */
import { hasCard, tel10Of } from '../../src/data/loyalty';
import { ensureCard, getCard, stampOrder, unstampOrder } from './club';
import type { D1Like, Pedido } from './orders-db';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX = { nombre: 80, telefono: 25, email: 120, direccion: 200 };
type Campo = keyof typeof MAX;

/** Los campos que de verdad cambian, ya limpios; o el mensaje de error. */
export function contactChanges(before: Pedido, body: Record<string, unknown>): Partial<Record<Campo, string>> | string {
  const out: Partial<Record<Campo, string>> = {};
  for (const k of Object.keys(MAX) as Campo[]) {
    if (typeof body[k] !== 'string') continue;
    let v = (body[k] as string).trim().slice(0, MAX[k]);
    if (k === 'email') v = v.toLowerCase();
    if (v !== before[k]) out[k] = v;
  }
  if (out.nombre !== undefined && out.nombre.length < 2) return 'Falta el nombre.';
  if (out.telefono !== undefined && out.telefono.replace(/\D/g, '').length < 10) return 'El teléfono debe tener 10 dígitos.';
  if (out.email !== undefined && !EMAIL_RE.test(out.email)) return 'Revisa el correo.';
  if (out.direccion !== undefined && (before.entrega !== 'A domicilio' || out.direccion.length < 5)) return 'Revisa la dirección.';
  return out;
}

/** Guarda los cambios. Regresa los celulares cuya tarjeta pudo cambiar. */
export async function editContact(db: D1Like, before: Pedido, ch: Partial<Record<Campo, string>>, now = new Date()): Promise<string[]> {
  const { folio } = before;
  const next = { ...before, ...ch };
  const from = tel10Of(before.telefono);
  const to = tel10Of(next.telefono);
  const moved = from !== to;
  const fecha = now.toISOString();

  let rekey = false;
  if (moved && hasCard(from) && hasCard(to) && (await getCard(db, from)) && !(await getCard(db, to))) {
    const other = await db.prepare('SELECT 1 AS x FROM pedidos WHERE tel10 = ? AND folio != ? LIMIT 1').bind(from, folio).first();
    rekey = !other; // número mal escrito: la tarjeta era solo de este pedido y se corrige entera
  }
  // la tarjeta es de alguien más (o ya existe la otra): solo se mueve el sello de este pedido
  if (moved && !rekey && before.sellado) await unstampOrder(db, folio, now);

  const keys = Object.keys(ch) as Campo[];
  const stmts = [
    db
      .prepare(`UPDATE pedidos SET ${keys.map((k) => `${k} = ?`).join(', ')}, tel10 = ?, actualizado = ? WHERE folio = ?`)
      .bind(...keys.map((k) => ch[k]), to, fecha, folio),
  ];
  if (rekey) {
    stmts.push(
      db.prepare('UPDATE tarjetas SET tel10 = ?, actualizado = ? WHERE tel10 = ?').bind(to, fecha, from),
      db.prepare('UPDATE tarjeta_movs SET tel10 = ? WHERE tel10 = ?').bind(to, from),
      db.prepare('UPDATE premios SET tel10 = ? WHERE tel10 = ?').bind(to, from),
    );
  } else if (moved) {
    // para que el panel siga sabiendo qué correos ya salieron de este pedido
    stmts.push(db.prepare(`UPDATE tarjeta_movs SET tel10 = ? WHERE tel10 = ? AND folio = ? AND tipo IN ('correo', 'correo-pago')`).bind(to, from, folio));
  }
  // la tarjeta se corrige solo si traía el mismo dato que el pedido (o ninguno)
  for (const k of ['nombre', 'email'] as const) {
    if (ch[k] !== undefined) stmts.push(db.prepare(`UPDATE tarjetas SET ${k} = ? WHERE tel10 = ? AND ${k} IN ('', ?)`).bind(ch[k], to, before[k]));
  }
  await db.batch(stmts);

  if (moved && !rekey && before.estado !== 'cancelado') {
    await ensureCard(db, next.telefono, next.nombre, next.email, now);
    if (before.sellado || before.estado === 'entregado') await stampOrder(db, next, now);
  }
  return [...new Set([from, to])];
}
