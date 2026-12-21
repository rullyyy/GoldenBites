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
           fecha, hora, pago, notas, codigo, subtotal, descuento, envio, total, items)
         VALUES (?, ?, 'nuevo', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
};

const parse = (r: PedidoRow) => ({ ...r, pagado: !!r.pagado, items: JSON.parse(r.items) as Order['items'] });
export type Pedido = ReturnType<typeof parse>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Lista de pedidos.
 *   vista=activos     los que faltan por entregar (cualquier fecha)
 *   from/to           los de esos días de entrega (para el calendario), menos los cancelados
 *   vista=todos|entregado|cancelado   los últimos 300
 */
export async function listOrders(db: D1Like, q: { vista?: string; from?: string; to?: string }) {
  let sql = 'SELECT * FROM pedidos';
  const args: unknown[] = [];
  if (q.from && q.to && DAY.test(q.from) && DAY.test(q.to)) {
    sql += ` WHERE fecha BETWEEN ? AND ? AND estado != 'cancelado' ORDER BY fecha, hora = '', hora`;
    args.push(q.from, q.to);
  } else if (q.vista === 'entregado' || q.vista === 'cancelado') {
    sql += ' WHERE estado = ? ORDER BY fecha DESC, hora DESC LIMIT 300';
    args.push(q.vista);
  } else if (q.vista === 'todos') {
    sql += ' ORDER BY creado DESC LIMIT 300';
  } else {
    sql += ` WHERE estado IN (${ACTIVOS.map(() => '?').join(',')}) ORDER BY fecha, hora = '', hora`;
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
  const row = await db.prepare('SELECT * FROM pedidos WHERE folio = ?').bind(folio).first<PedidoRow>();
  return row ? parse(row) : null;
}
