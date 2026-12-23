-- IPD: a signed tally entry can be taken back without its doctor, by an Admin holding ipd.discounts.approve
-- (the application checks the permission). The take back is still its own reversal entry; what stands where
-- the doctor's signature would is a signature row marked by_admin, with the Admin's own reason and request
-- key. Without the mark, only the doctor of an entry signs, as before. The table stays append-only.

ALTER TABLE "ipd_tally_signatures"
  ADD COLUMN "by_admin" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "reason" TEXT,
  ADD COLUMN "idempotency_key" TEXT,
  ADD CONSTRAINT "ipd_tally_signatures_admin_chk" CHECK (
    "by_admin" = ("reason" IS NOT NULL)
    AND "by_admin" = ("idempotency_key" IS NOT NULL)
    AND ("reason" IS NULL OR (length(btrim("reason")) > 0 AND length("reason") <= 160))
    AND ("idempotency_key" IS NULL OR length(btrim("idempotency_key")) > 0)
  );
CREATE UNIQUE INDEX "ipd_tally_signatures_idempotency_key"
  ON "ipd_tally_signatures"("tenant_id", "idempotency_key");

-- As before, plus the one case: by_admin may sign a take back (and nothing else). What it takes back must have
-- been signed, for either signer.
CREATE OR REPLACE FUNCTION ipd_tally_signatures_guard_insert()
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
