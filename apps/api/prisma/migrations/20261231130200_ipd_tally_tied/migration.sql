-- Money guards step 5 (docs/ipd/money-guards-plan.md, findings 3, 4 and 8).
--
-- 1. A doctor's (or an Admin's) signature and the charge it puts on the bill, or takes off it, are written
--    together: checked at COMMIT. A lone signature could never be charged again (one signature for each entry),
--    and a signed take back without its reversal left money on the bill.
-- 2. A discharged admission takes no tally entry, no signature and no tally charge. Daily and hand-entered
--    charges and discounts are decided with discharge and are not touched here.
-- 3. The tally guards refuse a transaction stricter than read committed: its older snapshot could miss a
--    discharge, a cancel or a reversal committed while the insert waited for the admission row.
--
-- Each function is the newest earlier definition with every earlier rule kept; only the rules above are added.
-- No new table, grant or policy.

-- From 20261229110100, plus the isolation and discharge refusals.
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
     WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.charge_item_id AND c.kind = 'INVESTIGATION'
  ) THEN
    RAISE EXCEPTION 'a procedure is one of the priced items' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- From 20261230100000, plus the isolation and discharge refusals.
CREATE OR REPLACE FUNCTION ipd_tally_signatures_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  a record;
  e record;
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'the tally is signed only in a read committed transaction' USING ERRCODE = '23514';
  END IF;
  SELECT status::text AS status INTO a
    FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id FOR NO KEY UPDATE;
  IF a.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'a cancelled admission takes no signature' USING ERRCODE = '23514';
  END IF;
  IF a.status = 'DISCHARGED' THEN
    RAISE EXCEPTION 'a discharged admission takes no signature' USING ERRCODE = '23514';
  END IF;
  SELECT t.reverses_id, d.user_id INTO e
    FROM ipd_tally_entries t
    JOIN doctor_profiles d ON d.tenant_id = t.tenant_id AND d.id = t.doctor_profile_id
   WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.tally_entry_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tally entry not found' USING ERRCODE = '23503';
  END IF;
  IF NEW.by_admin THEN
    IF e.reverses_id IS NULL THEN
      RAISE EXCEPTION 'without the doctor only a take back is signed' USING ERRCODE = '23514';
    END IF;
  ELSIF e.user_id IS DISTINCT FROM NEW.signed_by THEN
    RAISE EXCEPTION 'a doctor signs only their own entries' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM ipd_tally_entries r
              WHERE r.tenant_id = NEW.tenant_id AND r.reverses_id = NEW.tally_entry_id) THEN
    RAISE EXCEPTION 'a withdrawn entry is not signed' USING ERRCODE = '23514';
  END IF;
  IF e.reverses_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM ipd_tally_signatures s
     WHERE s.tenant_id = NEW.tenant_id AND s.tally_entry_id = e.reverses_id
  ) THEN
    RAISE EXCEPTION 'there is nothing signed to take back' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- From 20261229110200, plus the isolation and discharge refusals.
CREATE OR REPLACE FUNCTION ipd_charges_guard_tally()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  a record;
  e record;
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'a tally charge is written only in a read committed transaction' USING ERRCODE = '23514';
  END IF;
  SELECT status::text AS status INTO a
    FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id FOR NO KEY UPDATE;
  IF a.status = 'DISCHARGED' THEN
    RAISE EXCEPTION 'a discharged admission takes no tally charge' USING ERRCODE = '23514';
  END IF;
  IF NEW.entry_type = 'CHARGE' THEN
    -- the signed entry itself, the same day, count and kind
    SELECT t.reverses_id, t.kind::text AS kind, t.tally_date, t.quantity INTO e
      FROM ipd_tally_entries t
      JOIN ipd_tally_signatures s ON s.tenant_id = t.tenant_id AND s.tally_entry_id = t.id
     WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.tally_entry_id;
    IF NOT FOUND OR e.reverses_id IS NOT NULL OR e.tally_date <> NEW.charge_date OR e.quantity <> NEW.quantity
       OR NEW.kind::text <> (CASE e.kind WHEN 'VISIT' THEN 'CONSULTANT_VISIT' ELSE 'PROCEDURE' END) THEN
      RAISE EXCEPTION 'only a signed tally entry is charged' USING ERRCODE = '23514';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM ipd_tally_entries r
      JOIN ipd_tally_signatures s ON s.tenant_id = r.tenant_id AND s.tally_entry_id = r.id
     WHERE r.tenant_id = NEW.tenant_id AND r.reverses_id = NEW.tally_entry_id
  ) OR NOT EXISTS (
    -- the charge taken back is the one of that entry, so one signed reversal takes off only its own charge
    SELECT 1 FROM ipd_charges c
     WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.reverses_id AND c.tally_entry_id = NEW.tally_entry_id
  ) THEN
    RAISE EXCEPTION 'a tally charge is taken back only by a signed reversal' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- At COMMIT, after a signature: the entry's line (the entry, or the one it takes back) was charged, once; that
-- charge is reversed when a take back of it is signed, and live otherwise, whatever its revision. A line signed
-- both ways with no charge at all is refused too: its charge could still be added later. Both directions of one
-- transaction pass: sign and charge, sign a take back and reverse, or both pairs at once.
CREATE FUNCTION ipd_tally_signatures_charged()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  line text;
  taken boolean;
  written bigint;
  live bigint;
BEGIN
  SELECT coalesce(t.reverses_id, t.id) INTO line
    FROM ipd_tally_entries t WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.tally_entry_id;
  taken := EXISTS (
    SELECT 1 FROM ipd_tally_entries r
      JOIN ipd_tally_signatures s ON s.tenant_id = r.tenant_id AND s.tally_entry_id = r.id
     WHERE r.tenant_id = NEW.tenant_id AND r.reverses_id = line
  );
  -- a charge is reversed once (ipd_charges_reverses_key), so the join never counts one twice
  SELECT count(*), count(*) FILTER (WHERE u.id IS NULL) INTO written, live
    FROM ipd_charges c
    LEFT JOIN ipd_charges u ON u.tenant_id = c.tenant_id AND u.reverses_id = c.id
   WHERE c.tenant_id = NEW.tenant_id AND c.tally_entry_id = line AND c.entry_type = 'CHARGE';
  -- an unreadable line (another hospital's setting at commit) counts nothing and is refused
  IF line IS NULL OR written <> 1 OR live <> (CASE WHEN taken THEN 0 ELSE 1 END) THEN
    RAISE EXCEPTION 'a signature and its charge are written together' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER ipd_tally_signatures_charged AFTER INSERT ON ipd_tally_signatures
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ipd_tally_signatures_charged();
