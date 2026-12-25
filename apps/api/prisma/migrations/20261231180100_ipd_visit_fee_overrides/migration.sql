-- Visiting doctor, step 4: a different amount for ONE visit of an outside doctor. The override row is
-- append-only (SELECT and INSERT only). Before signing, the signature posts the override price. After signing,
-- one transaction writes the override, a reversal of the live charge and a new charge (the next revision).
-- Money is never edited or deleted.

CREATE TABLE "ipd_visit_fee_overrides" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "admission_id" TEXT NOT NULL,
    "tally_entry_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "previous_price_paise" INTEGER NOT NULL,
    "price_paise" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "replaces_charge_id" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ipd_visit_fee_overrides_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_visit_fee_overrides_price_chk" CHECK (
      "number" > 0 AND "previous_price_paise" >= 0 AND "price_paise" BETWEEN 1 AND 1000000000
      AND "price_paise" <> "previous_price_paise"
    ),
    CONSTRAINT "ipd_visit_fee_overrides_reason_chk" CHECK (
      length(btrim("reason")) > 0 AND length("reason") <= 160
    ),
    CONSTRAINT "ipd_visit_fee_overrides_key_chk" CHECK (length(btrim("idempotency_key")) > 0)
);
CREATE UNIQUE INDEX "ipd_visit_fee_overrides_tenant_id_id_key" ON "ipd_visit_fee_overrides"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_visit_fee_overrides_idempotency_key"
  ON "ipd_visit_fee_overrides"("tenant_id", "idempotency_key");
CREATE UNIQUE INDEX "ipd_visit_fee_overrides_entry_key"
  ON "ipd_visit_fee_overrides"("tenant_id", "tally_entry_id", "number");
CREATE UNIQUE INDEX "ipd_visit_fee_overrides_charge_key"
  ON "ipd_visit_fee_overrides"("tenant_id", "replaces_charge_id");
CREATE INDEX "ipd_visit_fee_overrides_admission_idx" ON "ipd_visit_fee_overrides"("tenant_id", "admission_id");

ALTER TABLE "ipd_visit_fee_overrides"
  ADD CONSTRAINT "ipd_visit_fee_overrides_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_visit_fee_overrides_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id")
    REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_visit_fee_overrides_admission_fkey" FOREIGN KEY ("tenant_id", "admission_id", "branch_id")
    REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_visit_fee_overrides_entry_fkey" FOREIGN KEY ("tenant_id", "tally_entry_id", "admission_id")
    REFERENCES "ipd_tally_entries"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_visit_fee_overrides_charge_fkey" FOREIGN KEY ("tenant_id", "replaces_charge_id", "admission_id")
    REFERENCES "ipd_charges"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_visit_fee_overrides_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ipd_visit_fee_overrides" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_visit_fee_overrides" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_visit_fee_overrides_app_all ON ipd_visit_fee_overrides
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE ipd_visit_fee_overrides TO hospigo_app;
GRANT ALL ON TABLE ipd_visit_fee_overrides TO hospigo_owner;
CREATE TRIGGER ipd_visit_fee_overrides_refuse_update BEFORE UPDATE ON ipd_visit_fee_overrides
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_visit_fee_overrides_refuse_delete BEFORE DELETE ON ipd_visit_fee_overrides
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_visit_fee_overrides_refuse_truncate BEFORE TRUNCATE ON ipd_visit_fee_overrides
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();

-- Only a standing visit of an outside doctor; a signed one names its live charge, an unsigned one none.
CREATE FUNCTION ipd_visit_fee_overrides_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  a record;
  e record;
  live record;
  last_number integer;
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'a visit amount is changed only in a read committed transaction' USING ERRCODE = '23514';
  END IF;
  SELECT status::text AS status INTO a
    FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id FOR NO KEY UPDATE;
  IF a.status IN ('CANCELLED', 'DISCHARGED') THEN
    RAISE EXCEPTION 'the amount of a finished admission does not change' USING ERRCODE = '23514';
  END IF;
  SELECT t.kind::text AS kind, t.reverses_id, t.visiting_doctor_id, t.quantity INTO e
    FROM ipd_tally_entries t
   WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.tally_entry_id
     AND t.admission_id = NEW.admission_id AND t.branch_id = NEW.branch_id;
  IF NOT FOUND OR e.kind <> 'VISIT' OR e.reverses_id IS NOT NULL OR e.visiting_doctor_id IS NULL
     OR NEW.price_paise::bigint * e.quantity > 1000000000 THEN
    RAISE EXCEPTION 'only the amount of an outside doctor''s visit changes' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM ipd_tally_entries r
              WHERE r.tenant_id = NEW.tenant_id AND r.reverses_id = NEW.tally_entry_id) THEN
    RAISE EXCEPTION 'a visit taken back keeps its amount' USING ERRCODE = '23514';
  END IF;
  SELECT max(o.number) INTO last_number
    FROM ipd_visit_fee_overrides o
   WHERE o.tenant_id = NEW.tenant_id AND o.tally_entry_id = NEW.tally_entry_id;
  IF NEW.number <> coalesce(last_number, 0) + 1 THEN
    RAISE EXCEPTION 'amount changes are numbered in order' USING ERRCODE = '23514';
  END IF;
  SELECT c.id, c.unit_price_paise INTO live
    FROM ipd_charges c
   WHERE c.tenant_id = NEW.tenant_id AND c.tally_entry_id = NEW.tally_entry_id AND c.entry_type = 'CHARGE'
     AND NOT EXISTS (SELECT 1 FROM ipd_charges u WHERE u.tenant_id = c.tenant_id AND u.reverses_id = c.id);
  IF EXISTS (SELECT 1 FROM ipd_tally_signatures s
              WHERE s.tenant_id = NEW.tenant_id AND s.tally_entry_id = NEW.tally_entry_id) THEN
    IF live.id IS NULL OR NEW.replaces_charge_id IS DISTINCT FROM live.id
       OR NEW.previous_price_paise <> live.unit_price_paise THEN
      RAISE EXCEPTION 'a signed visit''s change names its live charge' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.replaces_charge_id IS NOT NULL THEN
    RAISE EXCEPTION 'an unsigned visit has no charge to replace' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ipd_visit_fee_overrides_guard_insert BEFORE INSERT ON ipd_visit_fee_overrides
  FOR EACH ROW EXECUTE FUNCTION ipd_visit_fee_overrides_guard_insert();

-- One charge for each line AND revision (was: one for each line, ever).
DROP INDEX "ipd_charges_tally_key";
CREATE UNIQUE INDEX "ipd_charges_tally_key"
  ON "ipd_charges"("tenant_id", "tally_entry_id", "revision") WHERE "entry_type" = 'CHARGE';

-- From 20261231130200, with every earlier rule kept. Added: a line carries one LIVE charge, at the next
-- revision; a changed amount is the newest override's; above revision 1 that override names the charge just
-- reversed and no take back is signed; a reversal is also allowed when an override names exactly that charge.
CREATE OR REPLACE FUNCTION ipd_charges_guard_tally()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  a record;
  e record;
  o record;
  standing bigint;
  top integer;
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
    SELECT count(*) FILTER (WHERE u.id IS NULL), max(c.revision) INTO standing, top
      FROM ipd_charges c
      LEFT JOIN ipd_charges u ON u.tenant_id = c.tenant_id AND u.reverses_id = c.id
     WHERE c.tenant_id = NEW.tenant_id AND c.tally_entry_id = NEW.tally_entry_id AND c.entry_type = 'CHARGE';
    IF standing > 0 OR NEW.revision <> coalesce(top, 0) + 1 THEN
      RAISE EXCEPTION 'a tally line carries one charge at a time' USING ERRCODE = '23514';
    END IF;
    SELECT f.price_paise, f.replaces_charge_id INTO o
      FROM ipd_visit_fee_overrides f
     WHERE f.tenant_id = NEW.tenant_id AND f.tally_entry_id = NEW.tally_entry_id
     ORDER BY f.number DESC LIMIT 1;
    IF o.price_paise IS NOT NULL AND o.price_paise <> NEW.unit_price_paise THEN
      RAISE EXCEPTION 'a changed visit is charged at the changed amount' USING ERRCODE = '23514';
    END IF;
    IF NEW.revision > 1 AND (
      o.replaces_charge_id IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM ipd_charges p
         WHERE p.tenant_id = NEW.tenant_id AND p.id = o.replaces_charge_id
           AND p.tally_entry_id = NEW.tally_entry_id AND p.revision = NEW.revision - 1
      )
      OR EXISTS (
        SELECT 1 FROM ipd_tally_entries r
          JOIN ipd_tally_signatures s ON s.tenant_id = r.tenant_id AND s.tally_entry_id = r.id
         WHERE r.tenant_id = NEW.tenant_id AND r.reverses_id = NEW.tally_entry_id
      )
    ) THEN
      RAISE EXCEPTION 'a visit is charged again only for a changed amount' USING ERRCODE = '23514';
    END IF;
  ELSIF NOT (
    EXISTS (
      SELECT 1 FROM ipd_tally_entries r
        JOIN ipd_tally_signatures s ON s.tenant_id = r.tenant_id AND s.tally_entry_id = r.id
       WHERE r.tenant_id = NEW.tenant_id AND r.reverses_id = NEW.tally_entry_id
    )
    OR EXISTS (
      SELECT 1 FROM ipd_visit_fee_overrides f
       WHERE f.tenant_id = NEW.tenant_id AND f.tally_entry_id = NEW.tally_entry_id
         AND f.replaces_charge_id = NEW.reverses_id
    )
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

-- From 20261231130200. A changed amount leaves more than one charge row for a line, so "written once" becomes
-- "written": the line has been charged, and exactly one charge stands (none once a take back is signed).
CREATE OR REPLACE FUNCTION ipd_tally_signatures_charged()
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
  IF line IS NULL OR written < 1 OR live <> (CASE WHEN taken THEN 0 ELSE 1 END) THEN
    RAISE EXCEPTION 'a signature and its charge are written together' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

-- At COMMIT: an override that names a charge must have left its replacement, so an override alone can never
-- strip a signed visit off the bill.
CREATE FUNCTION ipd_visit_fee_overrides_replaced()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.replaces_charge_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM ipd_charges prior
      JOIN ipd_charges back ON back.tenant_id = prior.tenant_id AND back.reverses_id = prior.id
      JOIN ipd_charges fresh ON fresh.tenant_id = prior.tenant_id AND fresh.tally_entry_id = prior.tally_entry_id
        AND fresh.entry_type = 'CHARGE' AND fresh.revision = prior.revision + 1
     WHERE prior.tenant_id = NEW.tenant_id AND prior.id = NEW.replaces_charge_id
       AND fresh.unit_price_paise = NEW.price_paise
  ) THEN
    RAISE EXCEPTION 'a changed amount replaces the charge it names' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER ipd_visit_fee_overrides_replaced AFTER INSERT ON ipd_visit_fee_overrides
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ipd_visit_fee_overrides_replaced();
