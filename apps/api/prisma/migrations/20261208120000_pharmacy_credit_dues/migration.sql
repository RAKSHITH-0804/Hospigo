-- Pharmacy Part 12: credit and dues.
--
-- pharmacy_due_receipts: one receipt for money taken against dues (a customer pays what they owe, possibly across
--   several bills and several payment modes). Append-only. The money itself is in pharmacy_sale_payments rows that point
--   at the receipt (due_receipt_id), one per bill paid, so every bill's paid amount still comes from the ledger.
-- pharmacy_sale_payments.due_receipt_id: NULL for money taken when the bill was made, the receipt for a dues payment.
-- pharmacy_settings.credit_limit_default_paise: the hospital's default credit limit (NULL = no limit unless a customer has one).
--
-- Grants: hospigo_app gets SELECT and INSERT, never UPDATE or DELETE. hospigo_owner gets ALL. Forced row level security.

CREATE TABLE "pharmacy_due_receipts" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "receipt_number" TEXT NOT NULL,
    "financial_year" INTEGER NOT NULL,
    "customer_id" TEXT NOT NULL,
    "total_paise" INTEGER NOT NULL,
    "received_by" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pharmacy_due_receipts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pharmacy_due_receipts_total_chk" CHECK ("total_paise" > 0),
    CONSTRAINT "pharmacy_due_receipts_number_chk" CHECK (char_length("receipt_number") BETWEEN 1 AND 60)
);
CREATE UNIQUE INDEX "pharmacy_due_receipts_tenant_id_id_key" ON "pharmacy_due_receipts"("tenant_id", "id");
CREATE UNIQUE INDEX "pharmacy_due_receipts_number_key" ON "pharmacy_due_receipts"("tenant_id", "profile_id", "receipt_number");
CREATE UNIQUE INDEX "pharmacy_due_receipts_idempotency_key" ON "pharmacy_due_receipts"("tenant_id", "idempotency_key");
CREATE INDEX "pharmacy_due_receipts_customer_idx" ON "pharmacy_due_receipts"("tenant_id", "customer_id", "created_at" DESC);

ALTER TABLE "pharmacy_sale_payments" ADD COLUMN "due_receipt_id" TEXT;
CREATE INDEX "pharmacy_sale_payments_receipt_idx" ON "pharmacy_sale_payments"("tenant_id", "due_receipt_id") WHERE "due_receipt_id" IS NOT NULL;

ALTER TABLE "pharmacy_settings" ADD COLUMN "credit_limit_default_paise" INTEGER;
ALTER TABLE "pharmacy_settings" ADD CONSTRAINT "pharmacy_settings_credit_limit_chk"
  CHECK ("credit_limit_default_paise" IS NULL OR "credit_limit_default_paise" >= 0);

ALTER TABLE "pharmacy_due_receipts"
  ADD CONSTRAINT "pharmacy_due_receipts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_due_receipts_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_due_receipts_profile_fkey" FOREIGN KEY ("tenant_id", "profile_id") REFERENCES "pharmacy_business_profiles"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_due_receipts_customer_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "pharmacy_customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "pharmacy_due_receipts_received_by_fkey" FOREIGN KEY ("tenant_id", "received_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pharmacy_sale_payments"
  ADD CONSTRAINT "pharmacy_sale_payments_due_receipt_fkey" FOREIGN KEY ("tenant_id", "due_receipt_id") REFERENCES "pharmacy_due_receipts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pharmacy_due_receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pharmacy_due_receipts" FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_due_receipts_app_all ON pharmacy_due_receipts FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE pharmacy_due_receipts TO hospigo_app;
GRANT ALL ON TABLE pharmacy_due_receipts TO hospigo_owner;

CREATE TRIGGER pharmacy_due_receipts_refuse_update BEFORE UPDATE ON pharmacy_due_receipts FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_due_receipts_refuse_delete BEFORE DELETE ON pharmacy_due_receipts FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_row_change();
CREATE TRIGGER pharmacy_due_receipts_refuse_truncate BEFORE TRUNCATE ON pharmacy_due_receipts FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();
