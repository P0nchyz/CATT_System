-- ============================================================================
-- SQL statements to create constraints for the database schema
--
--   npx prisma migrate dev --name init --create-only
--
-- Append this file to the generated migration SQL file to add constraints to
-- the database schema.
--
--   npx prisma migrate dev
-- ============================================================================

-- 1. Pin each profile's account_role to the correct value
ALTER TABLE empleados
  ADD CONSTRAINT empleados_account_type_check
  CHECK (account_type = 'EMPLEADO');

ALTER TABLE directores_externos
  ADD CONSTRAINT directores_externos_account_type_check
  CHECK (account_type = 'DIRECTOR_EXTERNO');

ALTER TABLE alumnos
  ADD CONSTRAINT alumnos_account_type_check
  CHECK (account_type = 'ALUMNO');

-- 2. accounts.type is immutable
CREATE FUNCTION raise_account_type_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'accounts.type is immutable';
END $$;

CREATE TRIGGER account_type_immutable
  BEFORE UPDATE OF type ON accounts
  FOR EACH ROW
  WHEN (OLD.type IS DISTINCT FROM NEW.type)
  EXECUTE FUNCTION raise_account_type_immutable();


-- 3. account must have a profile
CREATE FUNCTION assert_account_has_profile() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT CASE NEW.type
    WHEN 'EMPLEADO'         THEN EXISTS (SELECT 1 FROM empleados WHERE account_id = NEW.id)
    WHEN 'DIRECTOR_EXTERNO' THEN EXISTS (SELECT 1 FROM directores_externos WHERE account_id = NEW.id)
    WHEN 'ALUMNO'           THEN EXISTS (SELECT 1 FROM alumnos WHERE account_id = NEW.id)
    ELSE FALSE
  END THEN
    RAISE EXCEPTION 'account % (%) has no matching profile', NEW.id, NEW.type;
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER account_requires_profile
  AFTER INSERT OR UPDATE OF type ON ACCOUNTS
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_account_has_profile();

-- 4. profile must have an account
CREATE FUNCTION assert_profile_not_orphaned() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE has_profile boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM accounts WHERE id = OLD.account_id) THEN
    RETURN NULL;
  END IF;

  EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE account_id = $1)', TG_TABLE_NAME)
    INTO has_profile USING OLD.account_id;

  IF NOT has_profile THEN
    RAISE EXCEPTION 'account % would be left without a % profile', OLD.account_id, TG_TABLE_NAME;
  END IF;
  RETURN NULL;
END;

CREATE CONSTRAINT TRIGGER empleados_not_orphaned
  AFTER DELETE OR UPDATE OF account_id ON empleados
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_profile_not_orphaned();

CREATE CONSTRAINT TRIGGER directores_externos_not_orphaned
  AFTER DELETE OR UPDATE OF account_id ON directores_externos
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_profile_not_orphaned();

CREATE CONSTRAINT TRIGGER alumnos_not_orphaned
  AFTER DELETE OR UPDATE OF account_id ON alumnos
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_profile_not_orphaned();
