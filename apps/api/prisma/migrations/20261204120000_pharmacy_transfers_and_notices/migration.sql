-- Pharmacy P1c(a): stock transfer between branches, and the small in-app notices of the Pharmacy.
--
-- pharmacy_transfers: one row per transfer. The sender's branch is charged at once (TRANSFER_OUT movements, made by the
--   stock engine) and the transfer is IN_TRANSIT until the receiving branch confirms (TRANSFER_IN movements). The ONLY
--   change a row ever gets is that confirmation: IN_TRANSIT -> RECEIVED or RECEIVED_WITH_DIFFERENCE (trigger and column
--   grants). A transfer is never edited or deleted; a correction is a new entry.
-- pharmacy_transfer_lines: what left, batch by batch (batch number, expiry, cost and MRP as they were). The received
--   quantity is set ONCE at confirmation (never more than was sent).
-- pharmacy_notices: a small in-app message for a branch (for example "the transfer arrived with a difference").
--   Only the read mark can change. Reading is for people who may adjust stock in that branch.
--
-- Grants: hospigo_app gets SELECT and INSERT, plus UPDATE of the confirmation columns (transfers, lines) and of the read
-- mark (notices); never DELETE. hospigo_owner gets ALL. hospigo_hq, hospigo_patient and hospigo_security get nothing.
-- Forced row level security on tenant_id.

CREATE TABLE "pharmacy_transfers" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "from_branch_id" TEXT NOT NULL,
    "to_branch_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IN_TRANSIT',
    "note" TEXT,
    "sent_by" TEXT NOT NULL,
    "sent_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_by" TEXT,
    "received_at" TIMESTAMPTZ(3),
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    CONSTRAINT "pharmacy_transfers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_transfers_status_chk"
      CHECK ("status" IN ('IN_TRANSIT', 'RECEIVED', 'RECEIVED_WITH_DIFFERENCE')),
    CONSTRAINT "pharmacy_transfers_branches_chk" CHECK ("from_branch_id" <> "to_branch_id"),
    CONSTRAINT "pharmacy_transfers_received_chk"
      CHECK (("status" = 'IN_TRANSIT') = ("received_by" IS NULL AND "received_at" IS NULL)),
    CONSTRAINT "pharmacy_transfers_note_chk" CHECK ("note" IS NULL OR char_length("note") <= 300),
    CONSTRAINT "pharmacy_transfers_key_chk" CHECK (char_length("idempotency_key") BETWEEN 8 AND 80)
);

CREATE UNIQUE INDEX "pharmacy_transfers_tenant_id_id_key" ON "pharmacy_transfers"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_transfers_key_key" ON "pharmacy_transfers"("tenant_id", "idempotency_key");
CREATE INDEX "pharmacy_transfers_from_idx" ON "pharmacy_transfers"("tenant_id", "from_branch_id", "sent_at" DESC);
CREATE INDEX "pharmacy_transfers_to_idx" ON "pharmacy_transfers"("tenant_id", "to_branch_id", "sent_at" DESC);

CREATE TABLE "pharmacy_transfer_lines" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "transfer_id" TEXT NOT NULL,
    "line_no" INTEGER NOT NULL,
    "medicine_id" TEXT NOT NULL,
    "source_batch_id" TEXT NOT NULL,
    "batch_number" TEXT NOT NULL,
    "expiry_date" DATE NOT NULL,
    "units_per_pack" INTEGER NOT NULL,
    "cost_per_pack_paise" INTEGER NOT NULL,
    "mrp_per_pack_paise" INTEGER NOT NULL,
    "quantity_sent" INTEGER NOT NULL,
    "quantity_received" INTEGER,
    CONSTRAINT "pharmacy_transfer_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_transfer_lines_line_chk" CHECK ("line_no" >= 1),
    CONSTRAINT "pharmacy_transfer_lines_sent_chk" CHECK ("quantity_sent" >= 1),
    CONSTRAINT "pharmacy_transfer_lines_received_chk"
      CHECK ("quantity_received" IS NULL OR ("quantity_received" >= 0 AND "quantity_received" <= "quantity_sent")),
    CONSTRAINT "pharmacy_transfer_lines_money_chk" CHECK ("cost_per_pack_paise" >= 0 AND "mrp_per_pack_paise" >= 1 AND "units_per_pack" >= 1)
);

CREATE UNIQUE INDEX "pharmacy_transfer_lines_tenant_id_id_key" ON "pharmacy_transfer_lines"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_transfer_lines_line_key" ON "pharmacy_transfer_lines"("tenant_id", "transfer_id", "line_no");

CREATE TABLE "pharmacy_notices" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reference_type" TEXT,
    "reference_id" TEXT,
    "details" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_by" TEXT,
    "read_at" TIMESTAMPTZ(3),
    CONSTRAINT "pharmacy_notices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_notices_kind_chk" CHECK (char_length("kind") BETWEEN 1 AND 40),
    CONSTRAINT "pharmacy_notices_ref_chk" CHECK (("reference_type" IS NULL) = ("reference_id" IS NULL)),
    CONSTRAINT "pharmacy_notices_read_chk" CHECK (("read_by" IS NULL) = ("read_at" IS NULL))
);

CREATE UNIQUE INDEX "pharmacy_notices_tenant_id_id_key" ON "pharmacy_notices"("tenant_id", "id");
CREATE INDEX "pharmacy_notices_branch_idx" ON "pharmacy_notices"("tenant_id", "branch_id", "created_at" DESC);

ALTER TABLE "pharmacy_transfers"
  ADD CONSTRAINT "pharmacy_transfers_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_transfers_from_fkey"
    FOREIGN KEY ("tenant_id", "from_branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_transfers_to_fkey"
    FOREIGN KEY ("tenant_id", "to_branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_transfers_sent_by_fkey"
    FOREIGN KEY ("tenant_id", "sent_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_transfers_received_by_fkey"
    FOREIGN KEY ("tenant_id", "received_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_transfer_lines"
  ADD CONSTRAINT "pharmacy_transfer_lines_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_transfer_lines_transfer_fkey"
    FOREIGN KEY ("tenant_id", "transfer_id") REFERENCES "pharmacy_transfers"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_transfer_lines_medicine_fkey"
    FOREIGN KEY ("tenant_id", "medicine_id") REFERENCES "medicines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_transfer_lines_batch_fkey"
    FOREIGN KEY ("tenant_id", "source_batch_id") REFERENCES "pharmacy_stock_batches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_notices"
  ADD CONSTRAINT "pharmacy_notices_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_notices_branch_fkey"
    FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_notices_read_by_fkey"
    FOREIGN KEY ("tenant_id", "read_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A transfer changes once: IN_TRANSIT -> RECEIVED or RECEIVED_WITH_DIFFERENCE, with who and when.
CREATE FUNCTION pharmacy_transfers_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'IN_TRANSIT' OR NEW.status = 'IN_TRANSIT' THEN
    RAISE EXCEPTION 'pharmacy_transfers: a transfer is confirmed once and never changed after that'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.from_branch_id <> OLD.from_branch_id
     OR NEW.to_branch_id <> OLD.to_branch_id OR NEW.sent_by <> OLD.sent_by OR NEW.sent_at <> OLD.sent_at
     OR NEW.idempotency_key <> OLD.idempotency_key OR NEW.request_hash <> OLD.request_hash
     OR NEW.note IS DISTINCT FROM OLD.note THEN
    RAISE EXCEPTION 'pharmacy_transfers: only the confirmation columns can change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pharmacy_transfers_bu BEFORE UPDATE ON "pharmacy_transfers"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_transfers_guard();

-- The received quantity of a line is set once, and only while its transfer is still in transit.
CREATE FUNCTION pharmacy_transfer_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.quantity_received IS NOT NULL THEN
    RAISE EXCEPTION 'pharmacy_transfer_lines: the received quantity is set once' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.transfer_id <> OLD.transfer_id
     OR NEW.line_no <> OLD.line_no OR NEW.medicine_id <> OLD.medicine_id OR NEW.source_batch_id <> OLD.source_batch_id
     OR NEW.batch_number <> OLD.batch_number OR NEW.expiry_date <> OLD.expiry_date
     OR NEW.units_per_pack <> OLD.units_per_pack OR NEW.cost_per_pack_paise <> OLD.cost_per_pack_paise
     OR NEW.mrp_per_pack_paise <> OLD.mrp_per_pack_paise OR NEW.quantity_sent <> OLD.quantity_sent THEN
    RAISE EXCEPTION 'pharmacy_transfer_lines: only the received quantity can change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pharmacy_transfer_lines_bu BEFORE UPDATE ON "pharmacy_transfer_lines"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_transfer_lines_guard();

-- Only the read mark of a notice can change, once.
CREATE FUNCTION pharmacy_notices_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.read_at IS NOT NULL THEN
    RAISE EXCEPTION 'pharmacy_notices: a notice is marked read once' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.branch_id <> OLD.branch_id
     OR NEW.kind <> OLD.kind OR NEW.reference_type IS DISTINCT FROM OLD.reference_type
     OR NEW.reference_id IS DISTINCT FROM OLD.reference_id OR NEW.details <> OLD.details
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'pharmacy_notices: only the read mark can change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pharmacy_notices_bu BEFORE UPDATE ON "pharmacy_notices"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_notices_guard();

ALTER TABLE "pharmacy_transfers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_transfers" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_transfer_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_transfer_lines" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_notices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_notices" FORCE ROW LEVEL SECURITY;

CREATE POLICY pharmacy_transfers_app_all ON pharmacy_transfers
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_transfer_lines_app_all ON pharmacy_transfer_lines
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_notices_app_all ON pharmacy_notices
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT ON TABLE pharmacy_transfers, pharmacy_transfer_lines, pharmacy_notices TO hospigo_app;
GRANT UPDATE ("status", "received_by", "received_at") ON TABLE pharmacy_transfers TO hospigo_app;
GRANT UPDATE ("quantity_received") ON TABLE pharmacy_transfer_lines TO hospigo_app;
GRANT UPDATE ("read_by", "read_at") ON TABLE pharmacy_notices TO hospigo_app;
GRANT ALL ON TABLE pharmacy_transfers, pharmacy_transfer_lines, pharmacy_notices TO hospigo_owner;
