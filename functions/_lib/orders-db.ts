/**
 * Pedidos en Cloudflare D1 (binding GB_DB, tablas en migrations/).
 * Sin el binding, la página sigue funcionando: los pedidos solo llegan por correo.
 */
import { orderTotals, type Order } from './emails';

/** Lo mínimo de D1 que usamos (así las pruebas pueden pasar una base falsa). */
export interface D1Like {
  prepare(sql: string): { bind(...v: unknown[]): { run(): Promise<unknown>; all<T = any>(): Promise<{ results: T[] }>; first<T = any>(): Promise<T | null> } };
  batch(stmts: unknown[]): Promise<unknown>;
}
export interface OrdersEnv {
  GB_DB?: D1Like;
}

export const ESTADOS = ['nuevo', 'confirmado', 'horneando', 'listo', 'entregado', 'cancelado'] as const;
export type Estado = (typeof ESTADOS)[number];
export const ACTIVOS: Estado[] = ['nuevo', 'confirmado', 'horneando', 'listo'];

/** Guarda un pedido recién recibido. */
export async function saveOrder(env: OrdersEnv, o: Order, now = new Date()) {
  const db = env.GB_DB;
  if (!db) return false;
  const t = orderTotals(o);
  const c = o.customer;
  const counts = new Map<string, number>();
  for (const it of o.items) for (const id of it.cookies) counts.set(id, (counts.get(id) ?? 0) + 1);

  await db.batch([
    db
      .prepare(
        `INSERT INTO pedidos (folio, creado, estado, pagado, nombre, telefono, tel10, email, entrega, zona, direccion, lat, lng,
           fecha, hora, pago, notas, codigo, subtotal, descuento, envio, total, items, premio)
         VALUES (?, ?, 'nuevo', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        o.folio,
        now.toISOString(),
        c.nombre,
        c.telefono,
        c.telefono.replace(/\D/g, '').slice(-10),
        c.email,
        c.entrega,
        c.zona,
        c.direccion,
        c.lat ?? null,
        c.lng ?? null,
        c.fecha,
        c.hora,
        c.pago,
        c.notas,
        o.descuento?.codigo ?? '',
        t.subtotal,
        t.descuento,
        t.envio,
        t.total,
        JSON.stringify(o.items),
        o.premio ? `${o.premio.caja} · ${o.premio.codigo}` : '',
      ),
    ...[...counts].map(([id, n]) => db.prepare('INSERT INTO pedido_galletas (folio, galleta, cantidad) VALUES (?, ?, ?)').bind(o.folio, id, n)),
  ]);
  return true;
}

export type PedidoRow = {
  folio: string;
  creado: string;
  actualizado: string | null;
  estado: Estado;
  pagado: number;
  nombre: string;
  telefono: string;
  email: string;
  entrega: string;
  zona: string;
  direccion: string;
  lat: number | null;
  lng: number | null;
  fecha: string;
  hora: string;
  pago: string;
  notas: string;
  codigo: string;
  subtotal: number;
  descuento: number;
  envio: number;
  total: number;
  items: string;
  nota_admin: string;
  premio?: string;
  /** 1 = ya sumó su sello */
  sellado?: number;
  /** Golden Club del cliente (de la tabla tarjetas) */
  club_nivel?: number | null;
  club_sellos?: number | null;
  club_token?: string | null;
  /** 1 = ya se le mandó el correo de "pedido entregado" */
  correo_entrega?: number;
  /** 1 = ya se le mandó el recordatorio de pago */
  correo_pago?: number;
};

/** Un pedido con su tarjeta del Golden Club y si ya salió su correo de entrega. */
const SELECT = `SELECT p.*, t.nivel AS club_nivel, t.sellos AS club_sellos, t.token AS club_token,
    EXISTS (SELECT 1 FROM tarjeta_movs m WHERE m.tel10 = p.tel10 AND m.folio = p.folio AND m.tipo = 'correo') AS correo_entrega,
    EXISTS (SELECT 1 FROM tarjeta_movs m WHERE m.tel10 = p.tel10 AND m.folio = p.folio AND m.tipo = 'correo-pago') AS correo_pago
  FROM pedidos p LEFT JOIN tarjetas t ON t.tel10 = p.tel10`;

const parse = (r: PedidoRow) => ({ ...r, pagado: !!r.pagado, items: JSON.parse(r.items) as Order['items'] });
export type Pedido = ReturnType<typeof parse>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Lista de pedidos.
 *   vista=activos     los que faltan por entregar (cualquier fecha)
 *   from/to           los de esos días de entrega (para el calendario), menos los cancelados
 *   vista=sinpagar    los que faltan por cobrar (entregados o no), menos los cancelados
 *   vista=todos|entregado|cancelado   los últimos 300
 */
export async function listOrders(db: D1Like, q: { vista?: string; from?: string; to?: string }) {
  let sql = SELECT;
  const args: unknown[] = [];
  if (q.from && q.to && DAY.test(q.from) && DAY.test(q.to)) {
    sql += ` WHERE p.fecha BETWEEN ? AND ? AND p.estado != 'cancelado' ORDER BY p.fecha, p.hora = '', p.hora`;
    args.push(q.from, q.to);
  } else if (q.vista === 'entregado' || q.vista === 'cancelado') {
    sql += ' WHERE p.estado = ? ORDER BY p.fecha DESC, p.hora DESC LIMIT 300';
    args.push(q.vista);
  } else if (q.vista === 'sinpagar') {
    sql += ` WHERE p.pagado = 0 AND p.estado != 'cancelado' ORDER BY p.fecha, p.hora = '', p.hora LIMIT 300`;
  } else if (q.vista === 'todos') {
    sql += ' ORDER BY p.creado DESC LIMIT 300';
  } else {
    sql += ` WHERE p.estado IN (${ACTIVOS.map(() => '?').join(',')}) ORDER BY p.fecha, p.hora = '', p.hora`;
    args.push(...ACTIVOS);
  }
  const { results } = await db.prepare(sql).bind(...args).all<PedidoRow>();
  return results.map(parse);
}

/** Cambia estado, pagado o la nota interna. Regresa el pedido actualizado, o null si no existe. */
export async function updateOrder(db: D1Like, folio: string, patch: { estado?: unknown; pagado?: unknown; nota_admin?: unknown }, now = new Date()) {
  const sets: string[] = [];
  const args: unknown[] = [];
  if (patch.estado !== undefined) {
    if (!ESTADOS.includes(patch.estado as Estado)) return 'Estado inválido.';
    sets.push('estado = ?');
    args.push(patch.estado);
  }
  if (patch.pagado !== undefined) {
    sets.push('pagado = ?');
    args.push(patch.pagado ? 1 : 0);
  }
  if (patch.nota_admin !== undefined) {
    sets.push('nota_admin = ?');
    args.push(String(patch.nota_admin).slice(0, 1000));
  }
  if (!sets.length) return 'Nada que cambiar.';
  sets.push('actualizado = ?');
  args.push(now.toISOString());
  await db.prepare(`UPDATE pedidos SET ${sets.join(', ')} WHERE folio = ?`).bind(...args, folio).run();
  return getOrder(db, folio);
}

/** Un pedido con los datos de su tarjeta del Golden Club. */
export async function getOrder(db: D1Like, folio: string) {
  const row = await db
    .prepare(`${SELECT} WHERE p.folio = ?`)
    .bind(folio)
    .first<PedidoRow>();
  return row ? parse(row) : null;
}

/**
 * Números para la pestaña Métricas. Cuentan por día de entrega (`fecha`) y nunca los cancelados.
 * Sin `from`/`to` toma todo.
 */
export async function metrics(db: D1Like, q: { from?: string; to?: string }) {
  const ranged = !!(q.from && q.to && DAY.test(q.from) && DAY.test(q.to));
  const where = `p.estado != 'cancelado'${ranged ? ' AND p.fecha BETWEEN ? AND ?' : ''}`;
  const args = ranged ? [q.from, q.to] : [];
  const all = <T>(sql: string) => db.prepare(sql).bind(...args).all<T>().then((r) => r.results);

  const [resumen] = await all<Record<string, number>>(`
    SELECT COUNT(*) pedidos, COALESCE(SUM(total),0) ventas, COALESCE(SUM(subtotal),0) galletas_monto,
           COALESCE(SUM(descuento),0) descuentos, COALESCE(SUM(envio),0) envios,
           COUNT(DISTINCT tel10) clientes,
           COALESCE(SUM(entrega = 'A domicilio'),0) domicilio,
           COALESCE(SUM(codigo != ''),0) con_codigo,
           COALESCE(SUM(CASE WHEN pagado = 0 THEN total ELSE 0 END),0) por_cobrar,
           COALESCE(SUM(pagado = 0),0) sin_pagar
    FROM pedidos p WHERE ${where}`);
  const galletas = await all<{ galleta: string; n: number; pedidos: number }>(`
    SELECT g.galleta, SUM(g.cantidad) n, COUNT(DISTINCT g.folio) pedidos
    FROM pedido_galletas g JOIN pedidos p ON p.folio = g.folio WHERE ${where}
    GROUP BY g.galleta ORDER BY n DESC`);
  const clientes = await all<{ nombre: string; telefono: string; pedidos: number; total: number; galletas: number; ultimo: string }>(`
    SELECT MAX(p.nombre) nombre, MAX(p.telefono) telefono, COUNT(*) pedidos, SUM(p.total) total,
           SUM((SELECT SUM(cantidad) FROM pedido_galletas g WHERE g.folio = p.folio)) galletas, MAX(p.fecha) ultimo
    FROM pedidos p WHERE ${where}
    GROUP BY p.tel10, lower(trim(p.nombre)) ORDER BY total DESC, pedidos DESC LIMIT 10`);
  const dias = await all<{ fecha: string; pedidos: number; ventas: number; galletas: number }>(`
    SELECT p.fecha, COUNT(*) pedidos, SUM(p.total) ventas,
           SUM((SELECT SUM(cantidad) FROM pedido_galletas g WHERE g.folio = p.folio)) galletas
    FROM pedidos p WHERE ${where} GROUP BY p.fecha ORDER BY p.fecha`);
  const cajas = await all<{ caja: string; n: number }>(`
    SELECT COALESCE(json_extract(i.value, '$.boxId'), 'loose') caja, COUNT(*) n
    FROM pedidos p, json_each(p.items) i WHERE ${where} GROUP BY caja ORDER BY n DESC`);
  const pagos = await all<{ pago: string; n: number; total: number }>(`
    SELECT p.pago, COUNT(*) n, SUM(p.total) total FROM pedidos p WHERE ${where} GROUP BY p.pago ORDER BY n DESC`);

  return { resumen, galletas, clientes, dias, cajas, pagos };
}
