-- CanchaOS - esquema portable.
--
-- Escrito en el subconjunto de SQL que entienden SQLite, PostgreSQL y MySQL por
-- igual. La garantia contra doble reserva no depende de rangos temporales de un
-- motor concreto: las reservas ocupan turnos discretos y la unicidad de
-- (cancha, turno) la hace cualquier base del mundo.

CREATE TABLE IF NOT EXISTS tenants (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  region_code   TEXT NOT NULL,
  coa_pack      TEXT NOT NULL,
  base_currency TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS venues (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id),
  name         TEXT NOT NULL,
  region_code  TEXT NOT NULL,   -- una cadena puede operar en varios paises
  timezone     TEXT NOT NULL,   -- IANA, por sede
  locale       TEXT NOT NULL,
  currency     TEXT NOT NULL,
  open_time    TEXT NOT NULL DEFAULT '08:00',
  close_time   TEXT NOT NULL DEFAULT '00:00'
);

CREATE TABLE IF NOT EXISTS courts (
  id           TEXT PRIMARY KEY,
  venue_id     TEXT NOT NULL REFERENCES venues(id),
  name         TEXT NOT NULL,
  sport        TEXT NOT NULL,
  slot_minutes INTEGER NOT NULL,
  has_lighting INTEGER NOT NULL DEFAULT 1,
  active       INTEGER NOT NULL DEFAULT 1
);

-- Tarifa por cancha, dia de semana y franja. weekday 0 = todos los dias.
CREATE TABLE IF NOT EXISTS price_rules (
  id          TEXT PRIMARY KEY,
  court_id    TEXT NOT NULL REFERENCES courts(id),
  weekday     INTEGER NOT NULL DEFAULT 0,
  start_min   INTEGER NOT NULL DEFAULT 0,
  end_min     INTEGER NOT NULL DEFAULT 1440,
  price_minor INTEGER NOT NULL,        -- precio de vidriera por turno
  label       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_price_court ON price_rules(court_id, weekday);

CREATE TABLE IF NOT EXISTS customers (
  id        TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  name      TEXT NOT NULL,
  email     TEXT,
  phone     TEXT,
  locale    TEXT NOT NULL DEFAULT 'en',
  no_shows  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bookings (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id),
  venue_id     TEXT NOT NULL REFERENCES venues(id),
  court_id     TEXT NOT NULL REFERENCES courts(id),
  customer_id  TEXT REFERENCES customers(id),
  start_utc    INTEGER NOT NULL,
  end_utc      INTEGER NOT NULL,
  local_date   TEXT NOT NULL,          -- fecha de pared en la sede, para la agenda
  slot_count   INTEGER NOT NULL,
  status       TEXT NOT NULL,          -- pending|deposit|confirmed|played|no_show|cancelled
  currency     TEXT NOT NULL,
  net_minor    INTEGER NOT NULL,
  tax_minor    INTEGER NOT NULL,
  gross_minor  INTEGER NOT NULL,
  paid_minor   INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_bookings_day ON bookings(venue_id, local_date);
CREATE INDEX IF NOT EXISTS ix_bookings_court ON bookings(court_id, start_utc);

-- La pieza que hace imposible la doble reserva en cualquier motor.
CREATE TABLE IF NOT EXISTS booking_slots (
  court_id       TEXT NOT NULL REFERENCES courts(id),
  slot_start_utc INTEGER NOT NULL,
  booking_id     TEXT NOT NULL REFERENCES bookings(id),
  PRIMARY KEY (court_id, slot_start_utc)
);

CREATE TABLE IF NOT EXISTS accounts (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  key       TEXT NOT NULL,
  code      TEXT NOT NULL,
  name      TEXT NOT NULL,
  type      TEXT NOT NULL,
  PRIMARY KEY (tenant_id, key)
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id),
  venue_id    TEXT REFERENCES venues(id),
  occurred_at INTEGER NOT NULL,
  fiscal_year TEXT NOT NULL,
  currency    TEXT NOT NULL,
  event_type  TEXT NOT NULL,
  event_key   TEXT NOT NULL,   -- idempotencia: un evento, un asiento
  source_type TEXT,
  source_id   TEXT,
  memo        TEXT NOT NULL DEFAULT '',
  reverses    TEXT REFERENCES journal_entries(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_journal_event ON journal_entries(tenant_id, event_key);
CREATE INDEX IF NOT EXISTS ix_journal_time ON journal_entries(tenant_id, occurred_at);

CREATE TABLE IF NOT EXISTS journal_lines (
  id          TEXT PRIMARY KEY,
  entry_id    TEXT NOT NULL REFERENCES journal_entries(id),
  tenant_id   TEXT NOT NULL REFERENCES tenants(id),
  account_key TEXT NOT NULL,
  account_code TEXT NOT NULL,
  side        TEXT NOT NULL,       -- debit | credit
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  cost_center TEXT,                -- la cancha: rentabilidad por metro cuadrado
  occurred_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_lines_account ON journal_lines(tenant_id, account_key, occurred_at);
CREATE INDEX IF NOT EXISTS ix_lines_entry ON journal_lines(entry_id);

CREATE TABLE IF NOT EXISTS assets (
  id              TEXT PRIMARY KEY,
  tenant_id       TEXT NOT NULL REFERENCES tenants(id),
  venue_id        TEXT REFERENCES venues(id),
  cost_center     TEXT,
  account_key     TEXT NOT NULL,
  name            TEXT NOT NULL,
  currency        TEXT NOT NULL,
  cost_minor      INTEGER NOT NULL,
  residual_minor  INTEGER NOT NULL DEFAULT 0,
  life_months     INTEGER NOT NULL,
  method          TEXT NOT NULL DEFAULT 'straight_line',
  in_service_utc  INTEGER NOT NULL,
  depreciated_months INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS domain_events (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  type        TEXT NOT NULL,
  payload     TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  posted_at   INTEGER
);
CREATE INDEX IF NOT EXISTS ix_events_pending ON domain_events(tenant_id, posted_at);
