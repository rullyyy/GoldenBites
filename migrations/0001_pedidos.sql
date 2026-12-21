-- Pedidos que llegan desde la página (functions/api/order.ts los guarda aquí además de mandar el correo).
-- Montos en pesos enteros. Fechas: `creado` en UTC (ISO), `fecha` = día de entrega (AAAA-MM-DD, Hermosillo).
CREATE TABLE IF NOT EXISTS pedidos (
  folio        TEXT PRIMARY KEY,
  creado       TEXT NOT NULL,
  actualizado  TEXT,
  -- nuevo · confirmado · horneando · listo · entregado · cancelado
  estado       TEXT NOT NULL DEFAULT 'nuevo',
  pagado       INTEGER NOT NULL DEFAULT 0,
  nombre       TEXT NOT NULL,
  telefono     TEXT NOT NULL,
  -- últimos 10 dígitos, para reconocer al mismo cliente
  tel10        TEXT NOT NULL,
  email        TEXT NOT NULL,
  entrega      TEXT NOT NULL,
  zona         TEXT NOT NULL DEFAULT '',
  direccion    TEXT NOT NULL DEFAULT '',
  lat          REAL,
  lng          REAL,
  fecha        TEXT NOT NULL,
  hora         TEXT NOT NULL DEFAULT '',
  pago         TEXT NOT NULL,
  notas        TEXT NOT NULL DEFAULT '',
  codigo       TEXT NOT NULL DEFAULT '',
  subtotal     INTEGER NOT NULL,
  descuento    INTEGER NOT NULL DEFAULT 0,
  envio        INTEGER NOT NULL DEFAULT 0,
  total        INTEGER NOT NULL,
  -- las cajas tal como se pidieron: [{kind, boxId?, cookies:[...]}]
  items        TEXT NOT NULL,
  -- apuntes internos de Golden Bites (el cliente no los ve)
  nota_admin   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS pedidos_fecha ON pedidos (fecha);
CREATE INDEX IF NOT EXISTS pedidos_estado ON pedidos (estado);
CREATE INDEX IF NOT EXISTS pedidos_tel10 ON pedidos (tel10);

-- Cuántas galletas de cada sabor lleva cada pedido (para la lista de horneado y las métricas).
CREATE TABLE IF NOT EXISTS pedido_galletas (
  folio    TEXT NOT NULL REFERENCES pedidos (folio) ON DELETE CASCADE,
  galleta  TEXT NOT NULL,
  cantidad INTEGER NOT NULL,
  PRIMARY KEY (folio, galleta)
);
CREATE INDEX IF NOT EXISTS pedido_galletas_galleta ON pedido_galletas (galleta);
