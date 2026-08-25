-- CanchaOS - esquema de PostgreSQL para produccion.
--
-- Es el mismo modelo que schema.sql, con lo que PostgreSQL agrega y SQLite no
-- tiene: aislamiento multi-tenant por Row Level Security, tipos de rango y una
-- segunda red de seguridad contra el solape de reservas.
--
-- La garantia portable (clave primaria sobre cancha + turno) se mantiene igual,
-- porque es la que permite que el mismo codigo corra en SQLite durante el
-- desarrollo y en PostgreSQL en produccion sin cambiar una linea del dominio.

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE tenants (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  region_code   TEXT NOT NULL,
  coa_pack      TEXT NOT NULL,
  base_currency TEXT NOT NULL,
  created_at    BIGINT NOT NULL
);

CREATE TABLE venues (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id),
  name        TEXT NOT NULL,
  region_code TEXT NOT NULL,
  timezone    TEXT NOT NULL,
  locale      TEXT NOT NULL,
  currency    TEXT NOT NULL,
  open_time   TEXT NOT NULL DEFAULT '08:00',
  close_time  TEXT NOT NULL DEFAULT '00:00'
);

CREATE TABLE courts (
  id           TEXT PRIMARY KEY,
  venue_id     TEXT NOT NULL REFERENCES venues(id),
  tenant_id    TEXT NOT NULL REFERENCES tenants(id),
  name         TEXT NOT NULL,
  sport        TEXT NOT NULL,
  slot_minutes INTEGER NOT NULL,
  has_lighting BOOLEAN NOT NULL DEFAULT TRUE,
  active       BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE bookings (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id),
  venue_id    TEXT NOT NULL REFERENCES venues(id),
  court_id    TEXT NOT NULL REFERENCES courts(id),
  customer_id TEXT,
  start_utc   BIGINT NOT NULL,
  end_utc     BIGINT NOT NULL,
  -- rango temporal derivado: habilita la restriccion de exclusion de abajo
  during      TSTZRANGE GENERATED ALWAYS AS (
                tstzrange(to_timestamp(start_utc / 1000.0), to_timestamp(end_utc / 1000.0), '[)')
              ) STORED,
  local_date  DATE NOT NULL,
  slot_count  INTEGER NOT NULL,
  status      TEXT NOT NULL,
  currency    TEXT NOT NULL,
  net_minor   BIGINT NOT NULL,
  tax_minor   BIGINT NOT NULL,
  gross_minor BIGINT NOT NULL,
  paid_minor  BIGINT NOT NULL DEFAULT 0,
  created_at  BIGINT NOT NULL
);

-- Segunda red: PostgreSQL rechaza cualquier solape aunque la reserva no encaje
-- en la grilla de turnos (un evento privado de tres horas y cuarto, por ejemplo).
ALTER TABLE bookings ADD CONSTRAINT no_overlap
  EXCLUDE USING gist (court_id WITH =, during WITH &&)
  WHERE (status <> 'cancelled');

CREATE TABLE booking_slots (
  court_id       TEXT NOT NULL REFERENCES courts(id),
  slot_start_utc BIGINT NOT NULL,
  booking_id     TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  tenant_id      TEXT NOT NULL REFERENCES tenants(id),
  PRIMARY KEY (court_id, slot_start_utc)
);

CREATE TABLE journal_entries (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id),
  venue_id    TEXT REFERENCES venues(id),
  occurred_at BIGINT NOT NULL,
  fiscal_year TEXT NOT NULL,
  currency    TEXT NOT NULL,
  event_type  TEXT NOT NULL,
  event_key   TEXT NOT NULL,
  source_type TEXT,
  source_id   TEXT,
  memo        TEXT NOT NULL DEFAULT '',
  reverses    TEXT REFERENCES journal_entries(id),
  UNIQUE (tenant_id, event_key)
);

CREATE TABLE journal_lines (
  id           TEXT PRIMARY KEY,
  entry_id     TEXT NOT NULL REFERENCES journal_entries(id),
  tenant_id    TEXT NOT NULL REFERENCES tenants(id),
  account_key  TEXT NOT NULL,
  account_code TEXT NOT NULL,
  side         TEXT NOT NULL CHECK (side IN ('debit','credit')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  cost_center  TEXT,
  occurred_at  BIGINT NOT NULL
);
CREATE INDEX ix_lines_account ON journal_lines(tenant_id, account_key, occurred_at);

-- El ledger no se edita ni se borra: se corrige por contra-asiento.
CREATE RULE journal_lines_no_update AS ON UPDATE TO journal_lines DO INSTEAD NOTHING;
CREATE RULE journal_lines_no_delete AS ON DELETE TO journal_lines DO INSTEAD NOTHING;

-- Aislamiento multi-tenant en la base, no en un WHERE que alguien puede olvidar.
ALTER TABLE venues         ENABLE ROW LEVEL SECURITY;
ALTER TABLE courts         ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings       ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_slots  ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_lines  ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON venues
  USING (tenant_id = current_setting('canchaos.tenant_id', true));
CREATE POLICY tenant_isolation ON courts
  USING (tenant_id = current_setting('canchaos.tenant_id', true));
CREATE POLICY tenant_isolation ON bookings
  USING (tenant_id = current_setting('canchaos.tenant_id', true));
CREATE POLICY tenant_isolation ON booking_slots
  USING (tenant_id = current_setting('canchaos.tenant_id', true));
CREATE POLICY tenant_isolation ON journal_entries
  USING (tenant_id = current_setting('canchaos.tenant_id', true));
CREATE POLICY tenant_isolation ON journal_lines
  USING (tenant_id = current_setting('canchaos.tenant_id', true));

-- A escala de cadena, la tabla que crece sin freno es la de reservas.
-- Particionar por mes mantiene la agenda rapida con anos de historia:
--   CREATE TABLE bookings (...) PARTITION BY RANGE (start_utc);
