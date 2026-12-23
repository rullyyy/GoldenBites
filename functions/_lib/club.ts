/**
 * Golden Club en D1: tarjetas, sellos y premios (tablas en migrations/0002_golden_club.sql).
 * Las reglas (niveles, metas) están en src/data/loyalty.ts.
 */
import { addStamps, club, hasCard, nivelDe, removeStamp, tel10Of, type Nivel } from '../../src/data/loyalty';
import type { D1Like } from './orders-db';

export type Tarjeta = { tel10: string; token: string; nombre: string; email: string; nivel: number; sellos: number; total: number };
export type Premio = { codigo: string; tel10: string; nivel: number; caja: string; creado: string; usado_en: string | null; usado_folio: string | null };

const rand = (n: number, abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') =>
  [...crypto.getRandomValues(new Uint8Array(n))].map((b) => abc[b % abc.length]).join('');
const newToken = () => rand(22, 'abcdefghijkmnopqrstuvwxyz23456789');
const newPremioCode = () => `REGALO-${rand(6)}`;

export const cardUrl = (origin: string, token: string) => `${origin}/tarjeta/?t=${token}`;

export async function getCard(db: D1Like, tel10: string) {
  return db.prepare('SELECT * FROM tarjetas WHERE tel10 = ?').bind(tel10).first<Tarjeta>();
}
export async function getCardByToken(db: D1Like, token: string) {
  if (!/^[a-z0-9]{16,40}$/.test(token)) return null;
  return db.prepare('SELECT * FROM tarjetas WHERE token = ?').bind(token).first<Tarjeta>();
}

/** Crea la tarjeta si no existe (sin sellos) y la regresa. */
export async function ensureCard(db: D1Like, telefono: string, nombre: string, email: string, now = new Date()): Promise<Tarjeta | null> {
  const tel10 = tel10Of(telefono);
  if (!hasCard(tel10)) return null;
  const found = await getCard(db, tel10);
  if (found) return found;
  const t: Tarjeta = { tel10, token: newToken(), nombre, email, nivel: 1, sellos: 0, total: 0 };
  await db
    .prepare('INSERT OR IGNORE INTO tarjetas (tel10, token, nombre, email, nivel, sellos, total, creado, actualizado) VALUES (?, ?, ?, ?, 1, 0, 0, ?, ?)')
    .bind(tel10, t.token, nombre, email, now.toISOString(), now.toISOString())
    .run();
  return (await getCard(db, tel10)) ?? t;
}

/** Suma `k` sellos a la tarjeta, guarda el historial y crea los premios ganados. */
async function giveStamps(db: D1Like, card: Tarjeta, k: number, tipo: 'sello' | 'cortesia', folio: string, now: Date) {
  const r = addStamps(card, k);
  const fecha = now.toISOString();
  const premios = r.premios.map((lv) => ({ codigo: newPremioCode(), lv }));
  await db.batch([
    db.prepare('UPDATE tarjetas SET nivel = ?, sellos = ?, total = total + ?, actualizado = ? WHERE tel10 = ?').bind(r.nivel, r.sellos, k, fecha, card.tel10),
    db.prepare('INSERT INTO tarjeta_movs (tel10, fecha, tipo, folio, cambio, detalle) VALUES (?, ?, ?, ?, ?, ?)').bind(card.tel10, fecha, tipo, folio, k, ''),
    ...premios.flatMap(({ codigo, lv }) => [
      db.prepare('INSERT INTO premios (codigo, tel10, nivel, caja, creado) VALUES (?, ?, ?, ?, ?)').bind(codigo, card.tel10, lv.n, lv.premio, fecha),
      db.prepare('INSERT INTO tarjeta_movs (tel10, fecha, tipo, folio, cambio, detalle) VALUES (?, ?, ?, ?, 0, ?)').bind(card.tel10, fecha, 'premio', folio, `${lv.premioNombre} · ${codigo}`),
    ]),
  ]);
  return { ...card, nivel: r.nivel, sellos: r.sellos, total: card.total + k, ganados: premios };
}

/** El sello de un pedido (una sola vez por pedido). Se da al marcarlo como Entregado. */
export async function stampOrder(db: D1Like, o: { folio: string; telefono: string; nombre: string; email: string }, now = new Date()) {
  const card = await ensureCard(db, o.telefono, o.nombre, o.email, now);
  if (!card) return null;
  const done = await db.prepare('SELECT sellado FROM pedidos WHERE folio = ?').bind(o.folio).first<{ sellado: number }>();
  if (done?.sellado) return card;
  const out = await giveStamps(db, card, 1, 'sello', o.folio, now);
  await db.prepare('UPDATE pedidos SET sellado = 1 WHERE folio = ?').bind(o.folio).run();
  return out;
}

/**
 * El pedido deja de estar entregado (se regresó o se canceló): se quita su sello.
 * Si ese sello había completado un nivel y el premio no se ha usado, el premio se borra
 * y la tarjeta regresa a como estaba antes de ese sello.
 */
export async function unstampOrder(db: D1Like, folio: string, now = new Date()) {
  const p = await db.prepare('SELECT telefono, sellado FROM pedidos WHERE folio = ?').bind(folio).first<{ telefono: string; sellado: number }>();
  if (!p?.sellado) return;
  const card = await getCard(db, tel10Of(p.telefono));
  await db.prepare('UPDATE pedidos SET sellado = 0 WHERE folio = ?').bind(folio).run();
  if (!card) return;
  const fecha = now.toISOString();
  const { results: won } = await db
    .prepare(`SELECT pr.codigo, pr.nivel FROM tarjeta_movs m JOIN premios pr ON m.detalle LIKE '%' || pr.codigo WHERE m.tel10 = ? AND m.tipo = 'premio' AND m.folio = ? AND pr.usado_en IS NULL`)
    .bind(card.tel10, folio)
    .all<{ codigo: string; nivel: number }>();
  if (won.length) {
    // el sello había ganado un premio sin usar: se deshace todo
    const first = Math.min(...won.map((w) => w.nivel));
    await db.batch([
      ...won.map((w) => db.prepare('DELETE FROM premios WHERE codigo = ? AND usado_en IS NULL').bind(w.codigo)),
      db.prepare('UPDATE tarjetas SET nivel = ?, sellos = ?, total = MAX(total - 1, 0), actualizado = ? WHERE tel10 = ?').bind(first, nivelDe(first).meta - 1, fecha, card.tel10),
      db.prepare('INSERT INTO tarjeta_movs (tel10, fecha, tipo, folio, cambio, detalle) VALUES (?, ?, ?, ?, ?, ?)').bind(card.tel10, fecha, 'quitar', folio, -1, `ya no está entregado · premio ${won.map((w) => w.codigo).join(', ')} anulado`),
    ]);
    return;
  }
  const r = removeStamp(card);
  await db.batch([
    db.prepare('UPDATE tarjetas SET sellos = ?, total = MAX(total - 1, 0), actualizado = ? WHERE tel10 = ?').bind(r.sellos, fecha, card.tel10),
    db.prepare('INSERT INTO tarjeta_movs (tel10, fecha, tipo, folio, cambio, detalle) VALUES (?, ?, ?, ?, ?, ?)').bind(card.tel10, fecha, 'quitar', folio, -1, 'ya no está entregado'),
  ]);
}

/** Lo que se vería en la tarjeta si se suma 1 sello (para el correo y el ticket, antes de guardar). */
export function previewAfterStamp(card: Tarjeta) {
  const r = addStamps(card, 1);
  return { nivel: r.nivel, sellos: r.sellos, gano: r.premios[0] ?? null };
}

/* -------------------------------------------------------------- premios */

export type PremioCheck = { ok: true; premio: Premio; nivel: Nivel } | { ok: false; error: string };

/** El premio existe, no se ha usado y es de este celular. */
export async function checkPremio(db: D1Like | undefined, codigo: string, telefono: string): Promise<PremioCheck> {
  if (!db) return { ok: false, error: 'Los premios no están disponibles en este momento. Escríbenos por WhatsApp.' };
  const p = await db.prepare('SELECT * FROM premios WHERE codigo = ?').bind(codigo.trim().toUpperCase()).first<Premio>();
  if (!p) return { ok: false, error: 'Ese código de premio no existe. Revisa cómo lo escribiste.' };
  if (p.usado_en) return { ok: false, error: 'Este premio ya se usó.' };
  if (p.tel10 !== tel10Of(telefono)) return { ok: false, error: 'Este premio es de otra tarjeta: usa el celular con el que juntaste tus sellos.' };
  return { ok: true, premio: p, nivel: nivelDe(p.nivel) };
}

export async function usePremio(db: D1Like, codigo: string, folio: string, now = new Date()) {
  const fecha = now.toISOString();
  const p = await db.prepare('SELECT tel10, caja FROM premios WHERE codigo = ?').bind(codigo).first<{ tel10: string; caja: string }>();
  await db.batch([
    db.prepare('UPDATE premios SET usado_en = ?, usado_folio = ? WHERE codigo = ? AND usado_en IS NULL').bind(fecha, folio, codigo),
    db.prepare('INSERT INTO tarjeta_movs (tel10, fecha, tipo, folio, cambio, detalle) VALUES (?, ?, ?, ?, 0, ?)').bind(p?.tel10 ?? '', fecha, 'canje', folio, codigo),
  ]);
}

/* -------------------------------------------------------------- vista */

/** Lo que muestra la página de la tarjeta (y lo que va a Google Wallet). */
export async function cardView(db: D1Like, card: Tarjeta) {
  const { results: premios } = await db
    .prepare('SELECT codigo, nivel, caja, creado FROM premios WHERE tel10 = ? AND usado_en IS NULL ORDER BY creado')
    .bind(card.tel10)
    .all<{ codigo: string; nivel: number; caja: string; creado: string }>();
  const lv = nivelDe(card.nivel);
  return {
    club: club.nombre,
    token: card.token,
    nombre: card.nombre.split(/\s+/)[0] ?? '',
    nivel: lv.n,
    nivelNombre: `Nivel ${lv.nombre}`,
    icono: lv.icono,
    ultimo: lv.n === club.niveles.length,
    sellos: card.sellos,
    meta: lv.meta,
    faltan: lv.meta - card.sellos,
    siguientePremio: lv.premioNombre,
    total: card.total,
    premios: premios.map((p) => ({ codigo: p.codigo, caja: nivelDe(p.nivel).premioNombre })),
    niveles: club.niveles.map((n) => ({ n: n.n, nombre: `Nivel ${n.nombre}`, meta: n.meta, premio: n.premioNombre, icono: n.icono })),
  };
}
export type CardView = Awaited<ReturnType<typeof cardView>>;

/** Todas las tarjetas, para el panel: primero las más avanzadas. */
export async function listCards(db: D1Like) {
  const { results } = await db
    .prepare(
      `SELECT t.tel10, t.token, t.nombre, t.nivel, t.sellos, t.total,
              (SELECT COUNT(*) FROM pedidos p WHERE p.tel10 = t.tel10 AND p.estado != 'cancelado') AS pedidos,
              (SELECT MAX(p.fecha) FROM pedidos p WHERE p.tel10 = t.tel10 AND p.estado != 'cancelado') AS ultimo,
              (SELECT COUNT(*) FROM premios r WHERE r.tel10 = t.tel10 AND r.usado_en IS NULL) AS premios
       FROM tarjetas t ORDER BY t.nivel DESC, t.sellos DESC, t.nombre LIMIT 1000`,
    )
    .bind()
    .all<{ tel10: string; token: string; nombre: string; nivel: number; sellos: number; total: number; pedidos: number; ultimo: string | null; premios: number }>();
  return results;
}

/* -------------------------------------------------------------- clientes de antes */

/**
 * Da tarjeta a quien había pedido antes de lanzar el club (y aún no tiene tarjeta):
 * 1 sello por cada pedido no cancelado,
 * más los sellos de cortesía (una sola vez por tarjeta). Se puede correr varias veces sin duplicar.
 */
export async function backfill(db: D1Like, now = new Date()) {
  const { results: orders } = await db
    .prepare(`SELECT folio, telefono, nombre, email FROM pedidos WHERE estado != 'cancelado' AND sellado = 0 ORDER BY creado`)
    .bind()
    .all<{ folio: string; telefono: string; nombre: string; email: string }>();
  // solo clientes que aún no tienen tarjeta: los nuevos ya la reciben al pedir y su sello llega al entregar
  const { results: cards } = await db.prepare('SELECT tel10 FROM tarjetas').bind().all<{ tel10: string }>();
  const withCard = new Set(cards.map((c) => c.tel10));
  const byTel = new Map<string, typeof orders>();
  for (const o of orders) {
    const t = tel10Of(o.telefono);
    if (!hasCard(t) || withCard.has(t)) continue;
    byTel.set(t, [...(byTel.get(t) ?? []), o]);
  }
  const out: { nombre: string; sellos: number; nivel: number; premios: number }[] = [];
  const fixed = await fixCourtesy(db, now);
  for (const [tel10, list] of byTel) {
    const last = list[list.length - 1];
    let card = await ensureCard(db, last.telefono, last.nombre, last.email, now);
    if (!card) continue;
    const gift = await db.prepare(`SELECT 1 AS x FROM tarjeta_movs WHERE tel10 = ? AND tipo = 'cortesia'`).bind(tel10).first<{ x: number }>();
    let ganados = 0;
    if (!gift && club.cortesiaIniciales) {
      const r = await giveStamps(db, card, club.cortesiaIniciales, 'cortesia', '', now);
      ganados += r.ganados.length;
      card = r;
    }
    for (const o of list) {
      const r = await giveStamps(db, card, 1, 'sello', o.folio, now);
      await db.prepare('UPDATE pedidos SET sellado = 1 WHERE folio = ?').bind(o.folio).run();
      ganados += r.ganados.length;
      card = r;
    }
    out.push({ nombre: card.nombre, sellos: card.sellos, nivel: card.nivel, premios: ganados });
  }
  return { clientes: out, ajustadas: fixed };
}

/**
 * Si una tarjeta recibió más sellos de cortesía de los que marca `club.cortesiaIniciales`
 * (porque la regla cambió después de activarla), le quita la diferencia. Solo baja los sellos del
 * nivel actual y nunca de 0.
 */
async function fixCourtesy(db: D1Like, now: Date) {
  const { results } = await db
    .prepare(`SELECT tel10, SUM(cambio) AS dado FROM tarjeta_movs WHERE tipo IN ('cortesia', 'cortesia-ajuste') GROUP BY tel10 HAVING SUM(cambio) > ?`)
    .bind(club.cortesiaIniciales)
    .all<{ tel10: string; dado: number }>();
  const fecha = now.toISOString();
  for (const r of results) {
    const extra = r.dado - club.cortesiaIniciales;
    await db.batch([
      db.prepare('UPDATE tarjetas SET sellos = MAX(sellos - ?, 0), total = MAX(total - ?, 0), actualizado = ? WHERE tel10 = ?').bind(extra, extra, fecha, r.tel10),
      db.prepare('INSERT INTO tarjeta_movs (tel10, fecha, tipo, folio, cambio, detalle) VALUES (?, ?, ?, ?, ?, ?)').bind(r.tel10, fecha, 'cortesia-ajuste', '', -extra, 'la cortesía cambió'),
    ]);
  }
  return results.length;
}
