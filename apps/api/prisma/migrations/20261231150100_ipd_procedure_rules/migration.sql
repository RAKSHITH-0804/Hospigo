-- Inpatient procedure items, step 2 (docs/ipd/procedure-items-plan.md).
--
-- 1. The tally takes a procedure as well as a test.
-- 2. An item's type changes one way only: a lab test becomes a procedure, and not while an OPD order waits.
-- 3. The OPD order guard locks the item while it reads it, so an order cannot slip in during such a change.
--
-- Items and prices keep their tables, row level security and grants. No new table, grant or policy.

-- From 20261231130200, accepting a procedure too.
CREATE OR REPLACE FUNCTION ipd_tally_entries_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  a record;
  target record;
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'the tally is written only in a read committed transaction' USING ERRCODE = '23514';
  END IF;
  SELECT status::text AS status INTO a
    FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id FOR NO KEY UPDATE;
  IF a.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'a cancelled admission takes no tally entry' USING ERRCODE = '23514';
  END IF;
  IF a.status = 'DISCHARGED' THEN
    RAISE EXCEPTION 'a discharged admission takes no tally entry' USING ERRCODE = '23514';
  END IF;
  IF NEW.reverses_id IS NOT NULL THEN
    SELECT reverses_id, kind, tally_date, doctor_profile_id, quantity, charge_item_id INTO target
      FROM ipd_tally_entries WHERE tenant_id = NEW.tenant_id AND id = NEW.reverses_id;
    IF NOT FOUND OR target.reverses_id IS NOT NULL
       OR (target.kind, target.tally_date, target.doctor_profile_id, target.quantity, target.charge_item_id)
          IS DISTINCT FROM
          (NEW.kind, NEW.tally_date, NEW.doctor_profile_id, NEW.quantity, NEW.charge_item_id) THEN
      RAISE EXCEPTION 'a reversal takes back one entry as it was' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.charge_item_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM charge_items c
     WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.charge_item_id AND c.kind IN ('INVESTIGATION', 'PROCEDURE')
  ) THEN
    RAISE EXCEPTION 'a procedure is one of the priced items' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- A move cannot be undone: OPD can never order that item or code again. Scans and the registration item never
-- move. The row is already locked when this runs, so the count sees every order written before it; an older
-- snapshot would miss some, so a stricter transaction is refused.
CREATE FUNCTION charge_items_guard_kind()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'an item changes type only in a read committed transaction' USING ERRCODE = '23514';
  END IF;
  IF OLD.kind::text <> 'INVESTIGATION' OR NEW.kind::text <> 'PROCEDURE' OR OLD.category::text <> 'LAB' THEN
    RAISE EXCEPTION 'the type of an item only changes from a lab test to a procedure' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM investigation_orders o
     WHERE o.tenant_id = OLD.tenant_id AND o.charge_item_id = OLD.id AND o.status = 'ORDERED'
  ) THEN
    RAISE EXCEPTION 'an item with a waiting OPD order keeps its type' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER charge_items_guard_kind BEFORE UPDATE ON charge_items
  FOR EACH ROW WHEN (OLD.kind IS DISTINCT FROM NEW.kind) EXECUTE FUNCTION charge_items_guard_kind();

-- From 20261219100000, with the lock on the item added (and the search path of 20261231130000 kept).
CREATE OR REPLACE FUNCTION investigation_orders_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v record;
  d record;
  c record;
BEGIN
  -- FOR SHARE: the visit cannot move on while the order is being written.
  SELECT status::text AS status, visit_type::text AS visit_type, doctor_profile_id INTO v
    FROM opd_visits WHERE tenant_id = NEW.tenant_id AND id = NEW.visit_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tests can only be ordered while the visit is in consultation' USING ERRCODE = '23514';
  END IF;
  IF v.visit_type = 'SCAN_ORDER' THEN
    -- raised by the reception on a visit that is already COMPLETED: the doctor is the referring doctor, or empty
    IF v.doctor_profile_id IS DISTINCT FROM NEW.doctor_profile_id THEN
      RAISE EXCEPTION 'a scan order carries the referring doctor of the visit' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.doctor_profile_id IS NULL THEN
      RAISE EXCEPTION 'an order needs the ordering doctor' USING ERRCODE = '23514';
    END IF;
    IF v.doctor_profile_id <> NEW.doctor_profile_id THEN
      RAISE EXCEPTION 'tests are ordered by the doctor of the visit' USING ERRCODE = '23514';
    END IF;
    IF v.status = 'IN_CONSULTATION' THEN
      SELECT user_id INTO d FROM doctor_profiles WHERE tenant_id = NEW.tenant_id AND id = NEW.doctor_profile_id;
      IF NOT FOUND OR d.user_id <> NEW.ordered_by THEN
        RAISE EXCEPTION 'tests are ordered by the doctor of the visit' USING ERRCODE = '23514';
      END IF;
    ELSIF v.status = 'COMPLETED' AND current_setting('app.amend_tests', true) = 'on' THEN
      NULL; -- an amend of the completed note adds the test (ordered_by is the person who amended)
    ELSE
      RAISE EXCEPTION 'tests can only be ordered while the visit is in consultation' USING ERRCODE = '23514';
    END IF;
  END IF;
  -- FOR SHARE: the item cannot become a procedure while the order is being written.
  SELECT code, name, kind::text AS kind, active INTO c
    FROM charge_items WHERE tenant_id = NEW.tenant_id AND id = NEW.charge_item_id FOR SHARE;
  IF NOT FOUND OR c.kind <> 'INVESTIGATION' OR NOT c.active THEN
    RAISE EXCEPTION 'only an active test of the hospital list can be ordered' USING ERRCODE = '23514';
  END IF;
  IF (c.code, c.name) IS DISTINCT FROM (NEW.code_snapshot, NEW.name_snapshot) THEN
    RAISE EXCEPTION 'the test name must be a true copy of the tests list' USING ERRCODE = '23514';
  END IF;
  IF NEW.status <> 'ORDERED' THEN
    RAISE EXCEPTION 'an order always starts as ORDERED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
