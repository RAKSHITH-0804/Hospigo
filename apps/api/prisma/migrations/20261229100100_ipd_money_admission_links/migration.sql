-- IPD Phase 4d: receipts, payments and the ledger can belong to an admission (a deposit) instead of a bill.
--
-- A row belongs to exactly one of the two. The old composite foreign keys include bill_id, and PostgreSQL does
-- not check a composite key when one of its columns is NULL, so each link that used bill_id gets a twin that
-- uses admission_id. Without the twins a deposit payment could sit on any receipt. Existing rows keep their
-- bill_id and need no update. Grants and row level security are table level and already cover the new column.

ALTER TABLE "receipts"       ALTER COLUMN "bill_id" DROP NOT NULL, ADD COLUMN "admission_id" TEXT;
ALTER TABLE "payments"       ALTER COLUMN "bill_id" DROP NOT NULL, ADD COLUMN "admission_id" TEXT;
ALTER TABLE "ledger_entries" ALTER COLUMN "bill_id" DROP NOT NULL, ADD COLUMN "admission_id" TEXT;

ALTER TABLE "receipts" ADD CONSTRAINT "receipts_owner_chk"
  CHECK (num_nonnulls("bill_id", "admission_id") = 1);
ALTER TABLE "payments" ADD CONSTRAINT "payments_owner_chk"
  CHECK (num_nonnulls("bill_id", "admission_id") = 1);
-- per entry type: an applied deposit names both the admission it came from and the bill it paid
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_owner_chk" CHECK (
  CASE
    WHEN "entry_type" = 'DEPOSIT_APPLIED' THEN "bill_id" IS NOT NULL AND "admission_id" IS NOT NULL
    WHEN "entry_type" IN ('PAYMENT', 'REFUND') THEN num_nonnulls("bill_id", "admission_id") = 1
    ELSE "bill_id" IS NOT NULL AND "admission_id" IS NULL
  END
);

-- An applied deposit points at the deposit payment it uses, so a later refund keeps the original mode. That
-- payment already has its own PAYMENT row, so "one ledger row per payment" becomes "one PAYMENT row".
ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_payment_link_chk";
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_payment_link_chk"
  CHECK (("entry_type" IN ('PAYMENT', 'DEPOSIT_APPLIED')) = ("payment_id" IS NOT NULL));
DROP INDEX "ledger_entries_payment_key";
CREATE UNIQUE INDEX "ledger_entries_payment_key"
  ON "ledger_entries"("tenant_id", "payment_id") WHERE "entry_type" = 'PAYMENT';
CREATE UNIQUE INDEX "ledger_entries_applied_key"
  ON "ledger_entries"("tenant_id", "payment_id", "bill_id") WHERE "entry_type" = 'DEPOSIT_APPLIED';

CREATE UNIQUE INDEX "receipts_tenant_id_id_admission_id_key" ON "receipts"("tenant_id", "id", "admission_id");
CREATE UNIQUE INDEX "payments_tenant_id_id_admission_id_key" ON "payments"("tenant_id", "id", "admission_id");
CREATE INDEX "receipts_admission_idx" ON "receipts"("tenant_id", "admission_id");
CREATE INDEX "payments_admission_idx" ON "payments"("tenant_id", "admission_id");
CREATE INDEX "ledger_entries_admission_idx" ON "ledger_entries"("tenant_id", "admission_id");

ALTER TABLE "receipts" ADD CONSTRAINT "receipts_admission_fkey"
  FOREIGN KEY ("tenant_id", "admission_id", "branch_id")
  REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_admission_fkey"
  FOREIGN KEY ("tenant_id", "admission_id", "branch_id")
  REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_admission_fkey"
  FOREIGN KEY ("tenant_id", "admission_id", "branch_id")
  REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- a deposit payment sits only on a receipt of the same admission (the old bill key stays for bill money)
ALTER TABLE "payments" ADD CONSTRAINT "payments_receipt_admission_fkey"
  FOREIGN KEY ("tenant_id", "receipt_id", "admission_id")
  REFERENCES "receipts"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- a ledger row of an admission names only a payment of that admission
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_payment_admission_fkey"
  FOREIGN KEY ("tenant_id", "payment_id", "admission_id")
  REFERENCES "payments"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE;
