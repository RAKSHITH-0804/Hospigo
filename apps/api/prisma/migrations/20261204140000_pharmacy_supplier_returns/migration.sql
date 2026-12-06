-- Pharmacy P4(b): supplier returns, kept apart from write-offs.
--
-- pharmacy_supplier_returns: one row per return to a supplier (near-expiry or damaged stock sent back), with the optional
--   credit note number the supplier gives back. pharmacy_supplier_return_lines: the batches and quantities with the
--   reason of each. The stock leaves through the stock engine as SUPPLIER_RETURN movements (a different movement type
--   from WRITE_OFF, so reports show them apart). Both tables are append-only: a return is never edited or deleted (a
--   trigger refuses it for every login, the application login has no UPDATE or DELETE grant).
--
-- Grants: hospigo_app gets SELECT and INSERT only. hospigo_owner gets ALL. hospigo_hq, hospigo_patient and
-- hospigo_security get nothing. Forced row level security on tenant_id.

CREATE TABLE "pharmacy_supplier_returns" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "credit_note_no" TEXT,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    CONSTRAINT "pharmacy_supplier_returns_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_supplier_returns_credit_chk"
      CHECK ("credit_note_no" IS NULL OR char_length(btrim("credit_note_no")) BETWEEN 1 AND 60),
    CONSTRAINT "pharmacy_supplier_returns_note_chk" CHECK ("note" IS NULL OR char_length("note") <= 300),
    CONSTRAINT "pharmacy_supplier_returns_key_chk" CHECK (char_length("idempotency_key") BETWEEN 8 AND 80)
);

CREATE UNIQUE INDEX "pharmacy_supplier_returns_tenant_id_id_key" ON "pharmacy_supplier_returns"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_supplier_returns_key_key" ON "pharmacy_supplier_returns"("tenant_id", "idempotency_key");
CREATE INDEX "pharmacy_supplier_returns_branch_idx"
  ON "pharmacy_supplier_returns"("tenant_id", "branch_id", "created_at" DESC);

CREATE TABLE "pharmacy_supplier_return_lines" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "return_id" TEXT NOT NULL,
    "line_no" INTEGER NOT NULL,
    "medicine_id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "quantity_units" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    CONSTRAINT "pharmacy_supplier_return_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_supplier_return_lines_line_chk" CHECK ("line_no" >= 1),
    CONSTRAINT "pharmacy_supplier_return_lines_qty_chk" CHECK ("quantity_units" >= 1),
    CONSTRAINT "pharmacy_supplier_return_lines_reason_chk" CHECK (char_length(btrim("reason")) BETWEEN 1 AND 300)
);

CREATE UNIQUE INDEX "pharmacy_supplier_return_lines_tenant_id_id_key" ON "pharmacy_supplier_return_lines"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_supplier_return_lines_line_key"
  ON "pharmacy_supplier_return_lines"("tenant_id", "return_id", "line_no");
CREATE UNIQUE INDEX "pharmacy_supplier_return_lines_batch_key"
  ON "pharmacy_supplier_return_lines"("tenant_id", "return_id", "batch_id");

ALTER TABLE "pharmacy_supplier_returns"
  ADD CONSTRAINT "pharmacy_supplier_returns_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_supplier_returns_branch_fkey"
    FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_supplier_returns_supplier_fkey"
    FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "pharmacy_suppliers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_supplier_returns_created_by_fkey"
    FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_supplier_return_lines"
  ADD CONSTRAINT "pharmacy_supplier_return_lines_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_supplier_return_lines_return_fkey"
    FOREIGN KEY ("tenant_id", "return_id") REFERENCES "pharmacy_supplier_returns"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_supplier_return_lines_medicine_fkey"
    FOREIGN KEY ("tenant_id", "medicine_id") REFERENCES "medicines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_supplier_return_lines_batch_fkey"
    FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "pharmacy_stock_batches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A supplier return is never edited. (Removing the hospital removes its rows by the cascade above; that is the only way
-- they go, and it is not available to the application login.)
CREATE FUNCTION pharmacy_supplier_returns_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%: a supplier return is never edited', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER pharmacy_supplier_returns_bu BEFORE UPDATE ON "pharmacy_supplier_returns"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_supplier_returns_immutable();
CREATE TRIGGER pharmacy_supplier_return_lines_bu BEFORE UPDATE ON "pharmacy_supplier_return_lines"
  FOR EACH ROW EXECUTE FUNCTION pharmacy_supplier_returns_immutable();

ALTER TABLE "pharmacy_supplier_returns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_supplier_returns" FORCE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_supplier_return_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_supplier_return_lines" FORCE ROW LEVEL SECURITY;

CREATE POLICY pharmacy_supplier_returns_app_all ON pharmacy_supplier_returns
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
CREATE POLICY pharmacy_supplier_return_lines_app_all ON pharmacy_supplier_return_lines
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT ON TABLE pharmacy_supplier_returns, pharmacy_supplier_return_lines TO hospigo_app;
GRANT ALL ON TABLE pharmacy_supplier_returns, pharmacy_supplier_return_lines TO hospigo_owner;
