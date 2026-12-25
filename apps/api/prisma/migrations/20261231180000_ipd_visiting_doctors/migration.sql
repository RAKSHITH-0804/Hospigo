-- Visiting doctor, steps 2 and 3 (docs/ipd/visiting-consultant-plan.md, design B): the hospital's list of
-- outside doctors, the login link of one, and IPD rows that name a staff doctor OR an outside one.
-- Forced RLS, hospigo_app only (nothing for HQ, patient or security logins), no DELETE; after insert only the
-- status columns can be changed (column grants). A new function is a trigger function: no EXECUTE grant.

CREATE TABLE "ipd_visiting_doctors" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "registration_no" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" TEXT,
    "updated_at" TIMESTAMPTZ(3),
    CONSTRAINT "ipd_visiting_doctors_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_visiting_doctors_name_chk" CHECK (length(btrim("name")) > 0 AND length("name") <= 80),
    CONSTRAINT "ipd_visiting_doctors_phone_chk" CHECK ("phone" ~ '^[0-9]{6,15}$'),
    CONSTRAINT "ipd_visiting_doctors_registration_chk" CHECK (
      "registration_no" IS NULL OR (length(btrim("registration_no")) > 0 AND length("registration_no") <= 40)
    )
);
CREATE UNIQUE INDEX "ipd_visiting_doctors_tenant_id_id_key" ON "ipd_visiting_doctors"("tenant_id", "id");
-- one active record for each phone number
CREATE UNIQUE INDEX "ipd_visiting_doctors_phone_key" ON "ipd_visiting_doctors"("tenant_id", "phone") WHERE "active";

-- The login of an outside doctor, with its history: a link is only ever ended, never changed or removed.
CREATE TABLE "ipd_visiting_logins" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "visiting_doctor_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_by" TEXT,
    "ended_at" TIMESTAMPTZ(3),
    "reason" TEXT,
    CONSTRAINT "ipd_visiting_logins_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_visiting_logins_ended_chk" CHECK (
      "active" = ("ended_at" IS NULL)
      AND ("ended_at" IS NULL) = ("ended_by" IS NULL)
      AND ("ended_at" IS NULL) = ("reason" IS NULL)
      AND ("reason" IS NULL OR (length(btrim("reason")) > 0 AND length("reason") <= 160))
    )
);
CREATE UNIQUE INDEX "ipd_visiting_logins_tenant_id_id_key" ON "ipd_visiting_logins"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_visiting_logins_user_key" ON "ipd_visiting_logins"("tenant_id", "user_id") WHERE "active";
CREATE UNIQUE INDEX "ipd_visiting_logins_doctor_key"
  ON "ipd_visiting_logins"("tenant_id", "visiting_doctor_id") WHERE "active";

ALTER TABLE "ipd_visiting_doctors"
  ADD CONSTRAINT "ipd_visiting_doctors_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_visiting_doctors_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_visiting_doctors_updated_by_fkey" FOREIGN KEY ("tenant_id", "updated_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_visiting_logins"
  ADD CONSTRAINT "ipd_visiting_logins_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_visiting_logins_doctor_fkey" FOREIGN KEY ("tenant_id", "visiting_doctor_id")
    REFERENCES "ipd_visiting_doctors"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_visiting_logins_user_fkey" FOREIGN KEY ("tenant_id", "user_id")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_visiting_logins_created_by_fkey" FOREIGN KEY ("tenant_id", "created_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_visiting_logins_ended_by_fkey" FOREIGN KEY ("tenant_id", "ended_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ipd_visiting_doctors" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_visiting_doctors" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_visiting_doctors_app_all ON ipd_visiting_doctors
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
ALTER TABLE "ipd_visiting_logins" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_visiting_logins" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_visiting_logins_app_all ON ipd_visiting_logins
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE ipd_visiting_doctors, ipd_visiting_logins TO hospigo_app;
GRANT UPDATE ("active", "updated_by", "updated_at") ON TABLE ipd_visiting_doctors TO hospigo_app;
GRANT UPDATE ("active", "ended_by", "ended_at", "reason") ON TABLE ipd_visiting_logins TO hospigo_app;
GRANT ALL ON TABLE ipd_visiting_doctors, ipd_visiting_logins TO hospigo_owner;

-- An ended link is history: it is never opened or rewritten.
CREATE FUNCTION ipd_visiting_logins_guard_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT OLD.active THEN
    RAISE EXCEPTION 'an ended login link never changes' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ipd_visiting_logins_guard_update BEFORE UPDATE ON ipd_visiting_logins
  FOR EACH ROW EXECUTE FUNCTION ipd_visiting_logins_guard_update();
CREATE TRIGGER ipd_visiting_doctors_refuse_delete BEFORE DELETE ON ipd_visiting_doctors
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_visiting_doctors_refuse_truncate BEFORE TRUNCATE ON ipd_visiting_doctors
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();
CREATE TRIGGER ipd_visiting_logins_refuse_delete BEFORE DELETE ON ipd_visiting_logins
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_visiting_logins_refuse_truncate BEFORE TRUNCATE ON ipd_visiting_logins
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();

-- An admission, a tally line and a visit fee name exactly one doctor: staff or outside. These three tables
-- already give hospigo_app table-wide grants, which cover the new column; no grant changes.
ALTER TABLE "ipd_admissions"
  ALTER COLUMN "consultant_id" DROP NOT NULL,
  ADD COLUMN "visiting_consultant_id" TEXT,
  ADD CONSTRAINT "ipd_admissions_consultant_chk" CHECK (num_nonnulls("consultant_id", "visiting_consultant_id") = 1),
  ADD CONSTRAINT "ipd_admissions_visiting_fkey" FOREIGN KEY ("tenant_id", "visiting_consultant_id")
    REFERENCES "ipd_visiting_doctors"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_tally_entries"
  ALTER COLUMN "doctor_profile_id" DROP NOT NULL,
  ADD COLUMN "visiting_doctor_id" TEXT,
  ADD CONSTRAINT "ipd_tally_entries_doctor_chk" CHECK (num_nonnulls("doctor_profile_id", "visiting_doctor_id") = 1),
  ADD CONSTRAINT "ipd_tally_entries_visiting_fkey" FOREIGN KEY ("tenant_id", "visiting_doctor_id")
    REFERENCES "ipd_visiting_doctors"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ipd_tally_entries_visiting_idx"
  ON "ipd_tally_entries"("tenant_id", "branch_id", "visiting_doctor_id", "tally_date");
ALTER TABLE "ipd_doctor_visit_fees"
  ALTER COLUMN "doctor_profile_id" DROP NOT NULL,
  ADD COLUMN "visiting_doctor_id" TEXT,
  ADD CONSTRAINT "ipd_doctor_visit_fees_doctor_chk" CHECK (num_nonnulls("doctor_profile_id", "visiting_doctor_id") = 1),
  ADD CONSTRAINT "ipd_doctor_visit_fees_visiting_fkey" FOREIGN KEY ("tenant_id", "visiting_doctor_id")
    REFERENCES "ipd_visiting_doctors"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ipd_doctor_visit_fees_visiting_idx"
  ON "ipd_doctor_visit_fees"("tenant_id", "branch_id", "visiting_doctor_id", "effective_from");

-- From 20261231170100, with the outside doctor copied by a take back like every other field.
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
    SELECT reverses_id, kind, tally_date, doctor_profile_id, visiting_doctor_id, quantity, charge_item_id
      INTO target
      FROM ipd_tally_entries WHERE tenant_id = NEW.tenant_id AND id = NEW.reverses_id;
    IF NOT FOUND OR target.reverses_id IS NOT NULL
       OR (target.kind, target.tally_date, target.doctor_profile_id, target.visiting_doctor_id, target.quantity,
           target.charge_item_id)
          IS DISTINCT FROM
          (NEW.kind, NEW.tally_date, NEW.doctor_profile_id, NEW.visiting_doctor_id, NEW.quantity,
           NEW.charge_item_id) THEN
      RAISE EXCEPTION 'a reversal takes back one entry as it was' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.charge_item_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM charge_items c
     WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.charge_item_id AND c.kind = 'PROCEDURE'
  ) THEN
    RAISE EXCEPTION 'a procedure is one of the priced items' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- From 20261231130200, plus the outside doctor: only the linked login, while the link, the doctor's record and
-- the login are all active. The rows are locked, so an unlink or a switch off cannot pass the signature.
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
  SELECT t.reverses_id, t.visiting_doctor_id, d.user_id INTO e
    FROM ipd_tally_entries t
    LEFT JOIN doctor_profiles d ON d.tenant_id = t.tenant_id AND d.id = t.doctor_profile_id
   WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.tally_entry_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tally entry not found' USING ERRCODE = '23503';
  END IF;
  IF NEW.by_admin THEN
    IF e.reverses_id IS NULL THEN
      RAISE EXCEPTION 'without the doctor only a take back is signed' USING ERRCODE = '23514';
    END IF;
  ELSIF e.visiting_doctor_id IS NOT NULL THEN
    PERFORM 1
       FROM ipd_visiting_logins l
       JOIN ipd_visiting_doctors v ON v.tenant_id = l.tenant_id AND v.id = l.visiting_doctor_id
       JOIN users u ON u.tenant_id = l.tenant_id AND u.id = l.user_id
      WHERE l.tenant_id = NEW.tenant_id AND l.visiting_doctor_id = e.visiting_doctor_id
        AND l.user_id = NEW.signed_by AND l.active AND v.active AND u.is_active
        FOR SHARE OF l, v;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'a doctor signs only their own entries' USING ERRCODE = '23514';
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
