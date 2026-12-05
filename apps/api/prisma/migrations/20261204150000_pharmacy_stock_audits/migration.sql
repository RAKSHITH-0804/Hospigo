-- Pharmacy P4(b): stock audit (count sheet, differences, approve as an adjustment).
--
-- pharmacy_stock_audits: one count of a branch's shelf. OPEN while people count; APPROVED (the differences are posted
--   as ADJUSTMENT movements by the stock engine) or CANCELLED. The status moves only OPEN -> APPROVED or OPEN ->
--   CANCELLED (trigger). A branch has at most ONE open audit at a time (partial unique index).
-- pharmacy_stock_audit_lines: one line per batch with stock, with the quantity the system held when the audit began
--   (system_units, never changed) and the counted quantity (set while the audit is OPEN, by a person). Lines change only
--   while the audit is open; the check on the parent takes a share lock, so a count can never slip in after the approval.
--
-- Grants: hospigo_app gets SELECT and INSERT, plus UPDATE of the named columns (status columns of the audit, the counted
-- columns of a line); never DELETE. hospigo_owner gets ALL. hospigo_hq, hospigo_patient and hospigo_security get
-- nothing. Forced row level security on tenant_id.

CREATE TABLE "pharmacy_stock_audits" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by" TEXT,
    "approved_at" TIMESTAMPTZ(3),
    "cancelled_by" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    "lines_changed" INTEGER,
    "units_plus" INTEGER,
    "units_minus" INTEGER,
    CONSTRAINT "pharmacy_stock_audits_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_stock_audits_status_chk" CHECK ("status" IN ('OPEN', 'APPROVED', 'CANCELLED')),
    CONSTRAINT "pharmacy_stock_audits_note_chk" CHECK ("note" IS NULL OR char_length("note") <= 300),
    CONSTRAINT "pharmacy_stock_audits_approved_chk"
      CHECK (("status" = 'APPROVED') = ("approved_by" IS NOT NULL AND "approved_at" IS NOT NULL)),
    CONSTRAINT "pharmacy_stock_audits_cancelled_chk"
      CHECK (("status" = 'CANCELLED') = ("cancelled_by" IS NOT NULL AND "cancelled_at" IS NOT NULL)),
    -- the summary of the differences is written once, by the approval, and only on an approved audit
    CONSTRAINT "pharmacy_stock_audits_summary_chk"
      CHECK (("lines_changed" IS NULL AND "units_plus" IS NULL AND "units_minus" IS NULL)
             OR ("status" = 'APPROVED' AND "lines_changed" >= 0 AND "units_plus" >= 0 AND "units_minus" >= 0))
);

CREATE UNIQUE INDEX "pharmacy_stock_audits_tenant_id_id_key" ON "pharmacy_stock_audits"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_stock_audits_open_key"
  ON "pharmacy_stock_audits"("tenant_id", "branch_id") WHERE "status" = 'OPEN';
CREATE INDEX "pharmacy_stock_audits_branch_idx"
  ON "pharmacy_stock_audits"("tenant_id", "branch_id", "created_at" DESC);

CREATE TABLE "pharmacy_stock_audit_lines" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "audit_id" TEXT NOT NULL,
    "line_no" INTEGER NOT NULL,
    "medicine_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "system_units" INTEGER NOT NULL,
    "counted_units" INTEGER,
    "counted_by" TEXT,
    "counted_at" TIMESTAMPTZ(3),
    CONSTRAINT "pharmacy_stock_audit_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_stock_audit_lines_line_chk" CHECK ("line_no" >= 1),
    CONSTRAINT "pharmacy_stock_audit_lines_system_chk" CHECK ("system_units" >= 0),
    CONSTRAINT "pharmacy_stock_audit_lines_counted_chk"
      CHECK (("counted_units" IS NULL) = ("counted_by" IS NULL) AND ("counted_units" IS NULL) = ("counted_at" IS NULL)
             AND ("counted_units" IS NULL OR "counted_units" BETWEEN 0 AND 1000000))
);

CREATE UNIQUE INDEX "pharmacy_stock_audit_lines_tenant_id_id_key" ON "pharmacy_stock_audit_lines"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_stock_audit_lines_line_key"
  ON "pharmacy_stock_audit_lines"("tenant_id", "audit_id", "line_no");
CREATE UNIQUE INDEX "pharmacy_stock_audit_lines_batch_key"
  ON "pharmacy_stock_audit_lines"("tenant_id", "audit_id", "batch_id");

ALTER TABLE "pharmacy_stock_audits"
  ADD CONSTRAINT "pharmacy_stock_audits_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_audits_branch_fkey"
    FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_audits_created_by_fkey"
    FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_audits_approved_by_fkey"
    FOREIGN KEY ("tenant_id", "approved_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_audits_cancelled_by_fkey"
    FOREIGN KEY ("tenant_id", "cancelled_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_stock_audit_lines"
  ADD CONSTRAINT "pharmacy_stock_audit_lines_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_audit_lines_audit_fkey"
    FOREIGN KEY ("tenant_id", "audit_id") REFERENCES "pharmacy_stock_audits"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_audit_lines_medicine_fkey"
    FOREIGN KEY ("tenant_id", "medicine_id") REFERENCES "medicines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_audit_lines_batch_fkey"
    FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "pharmacy_stock_batches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_stock_audit_lines_counted_by_fkey"
    FOREIGN KEY ("tenant_id", "counted_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The audit moves OPEN -> APPROVED or OPEN -> CANCELLED, once; its identity never changes.
CREATE FUNCTION pharmacy_stock_audits_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.branch_id <> OLD.branch_id
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at
     OR NEW.note IS DISTINCT FROM OLD.note THEN
    RAISE EXCEPTION 'pharmacy_stock_audits: identity, creator and note never change' USING ERRCODE = 'check_violation';
  END IF;
  -- the one change an approved audit gets: its summary is filled in, once, right after the approval
  IF OLD.status = 'APPROVED' AND NEW.status = 'APPROVED' AND OLD.lines_changed IS NULL AND NEW.lines_changed IS NOT NULL
     AND NEW.approved_by IS NOT DISTINCT FROM OLD.approved_by AND NEW.approved_at IS NOT DISTINCT FROM OLD.approved_at
     AND NEW.cancelled_by IS NULL AND NEW.cancelled_at IS NULL THEN
    RETURN NEW;
  END IF;
  IF OLD.status <> 'OPEN' OR NEW.status = 'OPEN' THEN
    RAISE EXCEPTION 'pharmacy_stock_audits: a finished audit does not change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pharmacy_stock_audits_bu BEFORE UPDATE ON "pharmacy_stock_audits"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_stock_audits_guard();

-- Lines are added and counted only while the audit is OPEN (the parent is share-locked, so a count waits for an approval
-- that is running and then finds it finished); the system quantity and the batch never change.
CREATE FUNCTION pharmacy_stock_audit_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status TEXT;
BEGIN
  SELECT status INTO parent_status FROM pharmacy_stock_audits
   WHERE tenant_id = NEW.tenant_id AND id = NEW.audit_id FOR SHARE;
  IF parent_status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'pharmacy_stock_audit_lines: lines change only while the audit is open' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.audit_id <> OLD.audit_id
       OR NEW.line_no <> OLD.line_no OR NEW.medicine_id <> OLD.medicine_id OR NEW.batch_id <> OLD.batch_id
       OR NEW.system_units <> OLD.system_units) THEN
    RAISE EXCEPTION 'pharmacy_stock_audit_lines: only the counted quantity can change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pharmacy_stock_audit_lines_biu BEFORE INSERT OR UPDATE ON "pharmacy_stock_audit_lines"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_stock_audit_lines_guard();

ALTER TABLE "pharmacy_stock_audits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_stock_audits" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_stock_audit_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_stock_audit_lines" FORCE ROW LEVEL SECURITY;

CREATE POLICY pharmacy_stock_audits_app_all ON pharmacy_stock_audits
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_stock_audit_lines_app_all ON pharmacy_stock_audit_lines
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT ON TABLE pharmacy_stock_audits, pharmacy_stock_audit_lines TO hospigo_app;
GRANT UPDATE ("status", "approved_by", "approved_at", "cancelled_by", "cancelled_at", "lines_changed", "units_plus",
              "units_minus") ON TABLE pharmacy_stock_audits TO hospigo_app;
GRANT UPDATE ("counted_units", "counted_by", "counted_at") ON TABLE pharmacy_stock_audit_lines TO hospigo_app;
GRANT ALL ON TABLE pharmacy_stock_audits, pharmacy_stock_audit_lines TO hospigo_owner;
