-- Lo que Prisma no sabe expresar, y que es el motivo entero de migrar a PostgreSQL.
--
-- Aqui viven los dos invariantes que en SQLite solo eran comentarios:
--   · el numero 5, imposibilidad de solape, en su forma por rango temporal
--   · el numero 8, aislamiento multi-tenant por Row Level Security
-- mas la inmutabilidad del mayor, que en SQLite dependia de que nadie escribiera
-- un UPDATE a mano.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ───────────────────────────────────────────────────────────────────────
-- 1. Segunda red contra la doble reserva
--
-- La primera es la clave primaria de booking_slots, que cubre la grilla normal
-- y funciona en cualquier motor. Esta cubre lo que la grilla no puede expresar:
-- un evento privado de tres horas y cuarto, un torneo que arranca 19:45.
-- ───────────────────────────────────────────────────────────────────────

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_no_overlap;
ALTER TABLE bookings ADD CONSTRAINT bookings_no_overlap
  EXCLUDE USING gist (
    court_id WITH =,
    tstzrange(
      to_timestamp(start_utc::double precision / 1000),
      to_timestamp(end_utc::double precision / 1000),
      '[)'
    ) WITH &&
  ) WHERE (status <> 'CANCELLED');

-- ───────────────────────────────────────────────────────────────────────
-- 2. El mayor es append-only
--
-- Con una excepcion, no con DO INSTEAD NOTHING: un borrado que falla en
-- silencio es peor que uno que falla. Si alguien intenta editar un asiento,
-- tiene que enterarse.
-- ───────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION ledger_append_only() RETURNS trigger AS $fn$
BEGIN
  RAISE EXCEPTION
    'El mayor es append-only: % sobre % no esta permitido. Corregi con un contra-asiento.',
    TG_OP, TG_TABLE_NAME
    USING ERRCODE = '2F002';
END
$fn$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS journal_lines_append_only ON journal_lines;
CREATE TRIGGER journal_lines_append_only
  BEFORE UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION ledger_append_only();

DROP TRIGGER IF EXISTS journal_entries_append_only ON journal_entries;
CREATE TRIGGER journal_entries_append_only
  BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_append_only();

-- ───────────────────────────────────────────────────────────────────────
-- 3. Aislamiento multi-tenant
--
-- Se aplica a toda tabla que tenga org_id, descubriendolas del catalogo en vez
-- de listarlas: una tabla nueva queda protegida sin que nadie se acuerde de
-- agregarla aqui.
--
-- FORCE es imprescindible: sin el, el dueño de la tabla se saltea sus propias
-- politicas y el aislamiento seria decorativo.
-- ───────────────────────────────────────────────────────────────────────

DO $rls$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'org_id' AND a.attnum > 0
     WHERE n.nspname = 'public' AND c.relkind = 'r'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I '
      'USING (org_id = current_setting(''canchaos.org_id'', true)) '
      'WITH CHECK (org_id = current_setting(''canchaos.org_id'', true))', t);
  END LOOP;
END
$rls$;

-- La organizacion se aisla por su propia clave.
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON organizations;
CREATE POLICY tenant_isolation ON organizations
  USING (id = current_setting('canchaos.org_id', true))
  WITH CHECK (id = current_setting('canchaos.org_id', true));

-- ───────────────────────────────────────────────────────────────────────
-- 4. El rol de la aplicacion
--
-- No es superusuario, y ese es el punto: un superusuario se saltea RLS y el
-- aislamiento no existiria. Las migraciones las corre el dueño; la aplicacion
-- corre con este.
-- ───────────────────────────────────────────────────────────────────────

DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'canchaos_app') THEN
    CREATE ROLE canchaos_app LOGIN PASSWORD 'canchaos' NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
$role$;

GRANT USAGE ON SCHEMA public TO canchaos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO canchaos_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO canchaos_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO canchaos_app;
