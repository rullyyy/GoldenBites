-- Golden Club: tarjetas de lealtad (ver src/data/loyalty.ts y functions/_lib/club.ts).

-- Una tarjeta por celular. `token` va en el enlace de la tarjeta (goldenbiteshmo.com/tarjeta/?t=…).
CREATE TABLE IF NOT EXISTS tarjetas (
  tel10        TEXT PRIMARY KEY,
  token        TEXT NOT NULL UNIQUE,
  nombre       TEXT NOT NULL DEFAULT '',
  email        TEXT NOT NULL DEFAULT '',
  nivel        INTEGER NOT NULL DEFAULT 1,
  sellos       INTEGER NOT NULL DEFAULT 0,
  -- sellos de toda la vida (no baja al subir de nivel)
  total        INTEGER NOT NULL DEFAULT 0,
  creado       TEXT NOT NULL,
  actualizado  TEXT NOT NULL
);

-- Historial: sello, cortesía, quitar (pedido cancelado), premio ganado, premio usado.
CREATE TABLE IF NOT EXISTS tarjeta_movs (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  tel10    TEXT NOT NULL,
  fecha    TEXT NOT NULL,
  tipo     TEXT NOT NULL,
  folio    TEXT NOT NULL DEFAULT '',
  cambio   INTEGER NOT NULL DEFAULT 0,
  detalle  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS tarjeta_movs_tel10 ON tarjeta_movs (tel10);

-- Premios ganados: un código personal de un solo uso.
CREATE TABLE IF NOT EXISTS premios (
  codigo       TEXT PRIMARY KEY,
  tel10        TEXT NOT NULL,
  nivel        INTEGER NOT NULL,
  caja         TEXT NOT NULL,
  creado       TEXT NOT NULL,
  usado_en     TEXT,
  usado_folio  TEXT
);
CREATE INDEX IF NOT EXISTS premios_tel10 ON premios (tel10);

-- ¿Este pedido ya sumó su sello?
ALTER TABLE pedidos ADD COLUMN sellado INTEGER NOT NULL DEFAULT 0;
-- premio canjeado en este pedido (código y caja), si hubo
ALTER TABLE pedidos ADD COLUMN premio TEXT NOT NULL DEFAULT '';
