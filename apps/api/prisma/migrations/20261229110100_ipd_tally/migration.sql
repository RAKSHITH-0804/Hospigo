-- IPD Phase 4f: the billing tally. A nurse or doctor writes each consultant visit and procedure; the doctor
-- signs their own entries. Only a signed entry is charged. A wrong entry is taken back by a reversal entry: an
-- unsigned one is then withdrawn, a signed one is taken off the bill when the reversal is signed too.
-- Both tables are append-only, forced RLS, SELECT and INSERT only, nothing for HQ.
-- A procedure is one of the hospital's priced items (the existing charge items of kind INVESTIGATION).

CREATE TYPE "ipd_tally_kind" AS ENUM ('VISIT', 'PROCEDURE');

CREATE TABLE "ipd_tally_entries" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "admission_id" TEXT NOT NULL,
    "tally_date" DATE NOT NULL,
    "kind" "ipd_tally_kind" NOT NULL,
    "doctor_profile_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "charge_item_id" TEXT,
    "reverses_id" TEXT,
    "reason" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ipd_tally_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_tally_entries_quantity_chk" CHECK ("quantity" BETWEEN 1 AND 1000),
    CONSTRAINT "ipd_tally_entries_procedure_chk" CHECK (("kind" = 'PROCEDURE') = ("charge_item_id" IS NOT NULL)),
    CONSTRAINT "ipd_tally_entries_reason_chk" CHECK (
      ("reverses_id" IS NOT NULL) = ("reason" IS NOT NULL)
      AND ("reason" IS NULL OR (length(btrim("reason")) > 0 AND length("reason") <= 160))
    ),
    CONSTRAINT "ipd_tally_entries_key_chk" CHECK (length(btrim("idempotency_key")) > 0)
);
CREATE TABLE "ipd_tally_signatures" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "admission_id" TEXT NOT NULL,
    "tally_entry_id" TEXT NOT NULL,
    "signed_by" TEXT NOT NULL,
    "signed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ipd_tally_signatures_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ipd_tally_entries_tenant_id_id_key" ON "ipd_tally_entries"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_tally_entries_tenant_id_id_admission_id_key"
  ON "ipd_tally_entries"("tenant_id", "id", "admission_id");
CREATE UNIQUE INDEX "ipd_tally_entries_idempotency_key" ON "ipd_tally_entries"("tenant_id", "idempotency_key");
CREATE UNIQUE INDEX "ipd_tally_entries_reverses_key" ON "ipd_tally_entries"("tenant_id", "reverses_id");
CREATE INDEX "ipd_tally_entries_admission_idx" ON "ipd_tally_entries"("tenant_id", "admission_id", "tally_date");
CREATE INDEX "ipd_tally_entries_doctor_idx"
  ON "ipd_tally_entries"("tenant_id", "branch_id", "doctor_profile_id", "tally_date");
CREATE UNIQUE INDEX "ipd_tally_signatures_tenant_id_id_key" ON "ipd_tally_signatures"("tenant_id", "id");
-- one signature for each entry
CREATE UNIQUE INDEX "ipd_tally_signatures_entry_key" ON "ipd_tally_signatures"("tenant_id", "tally_entry_id");
CREATE INDEX "ipd_tally_signatures_admission_idx" ON "ipd_tally_signatures"("tenant_id", "admission_id");

ALTER TABLE "ipd_tally_entries"
  ADD CONSTRAINT "ipd_tally_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_tally_entries_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id")
    REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_tally_entries_admission_fkey" FOREIGN KEY ("tenant_id", "admission_id", "branch_id")
    REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_tally_entries_doctor_fkey" FOREIGN KEY ("tenant_id", "doctor_profile_id")
    REFERENCES "doctor_profiles"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_tally_entries_item_fkey" FOREIGN KEY ("tenant_id", "charge_item_id")
    REFERENCES "charge_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_tally_entries_reverses_fkey" FOREIGN KEY ("tenant_id", "reverses_id", "admission_id")
    REFERENCES "ipd_tally_entries"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_tally_entries_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_tally_signatures"
  ADD CONSTRAINT "ipd_tally_signatures_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_tally_signatures_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id")
    REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_tally_signatures_admission_fkey" FOREIGN KEY ("tenant_id", "admission_id", "branch_id")
    REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_tally_signatures_entry_fkey" FOREIGN KEY ("tenant_id", "tally_entry_id", "admission_id")
    REFERENCES "ipd_tally_entries"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_tally_signatures_signed_by_fkey" FOREIGN KEY ("tenant_id", "signed_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- An entry: not on a cancelled admission; a reversal copies one entry that is not itself a reversal; a
-- procedure is a priced item. The admission row is locked, so an entry, its reversal and a signature cannot
-- pass each other.
CREATE FUNCTION ipd_tally_entries_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  a record;
  target record;
BEGIN
  SELECT status::text AS status INTO a
    FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id FOR NO KEY UPDATE;
  IF a.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'a cancelled admission takes no tally entry' USING ERRCODE = '23514';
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
CREATE TRIGGER ipd_tally_entries_guard_insert BEFORE INSERT ON ipd_tally_entries
  FOR EACH ROW EXECUTE FUNCTION ipd_tally_entries_guard_insert();

-- A signature: only the doctor of the entry; not on a withdrawn entry; a reversal only when the entry it takes
-- back was signed.
CREATE FUNCTION ipd_tally_signatures_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  a record;
  e record;
BEGIN
  SELECT status::text AS status INTO a
    FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id FOR NO KEY UPDATE;
  IF a.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'a cancelled admission takes no signature' USING ERRCODE = '23514';
  END IF;
  SELECT t.reverses_id, d.user_id INTO e
    FROM ipd_tally_entries t
    JOIN doctor_profiles d ON d.tenant_id = t.tenant_id AND d.id = t.doctor_profile_id
   WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.tally_entry_id;
  IF NOT FOUND OR e.user_id IS DISTINCT FROM NEW.signed_by THEN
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
CREATE TRIGGER ipd_tally_signatures_guard_insert BEFORE INSERT ON ipd_tally_signatures
  FOR EACH ROW EXECUTE FUNCTION ipd_tally_signatures_guard_insert();

ALTER TABLE "ipd_tally_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_tally_entries" FORCE ROW LEVEL SECURITY;
ALTER TABLE "ipd_tally_signatures" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_tally_signatures" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_tally_entries_app_all ON ipd_tally_entries
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY ipd_tally_signatures_app_all ON ipd_tally_signatures
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE ipd_tally_entries, ipd_tally_signatures TO hospigo_app;
GRANT ALL ON TABLE ipd_tally_entries, ipd_tally_signatures TO hospigo_owner;

CREATE TRIGGER ipd_tally_entries_refuse_update BEFORE UPDATE ON ipd_tally_entries
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_tally_entries_refuse_delete BEFORE DELETE ON ipd_tally_entries
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_tally_entries_refuse_truncate BEFORE TRUNCATE ON ipd_tally_entries
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();
CREATE TRIGGER ipd_tally_signatures_refuse_update BEFORE UPDATE ON ipd_tally_signatures
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_tally_signatures_refuse_delete BEFORE DELETE ON ipd_tally_signatures
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_tally_signatures_refuse_truncate BEFORE TRUNCATE ON ipd_tally_signatures
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();
