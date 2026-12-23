-- IPD Phase 4d: a refund request and a refund can belong to an admission (returning a deposit) instead of a
-- bill. A request of a bill keeps its bill and visit; a request of an admission has neither and is always of
-- type REFUND. As for receipts and payments, every link that used bill_id gets a twin that uses admission_id.
-- The application's UPDATE grant on refund_requests stays limited to the decision columns.

ALTER TABLE "refund_requests"
  ALTER COLUMN "bill_id" DROP NOT NULL,
  ALTER COLUMN "visit_id" DROP NOT NULL,
  ADD COLUMN "admission_id" TEXT;
ALTER TABLE "refunds" ALTER COLUMN "bill_id" DROP NOT NULL, ADD COLUMN "admission_id" TEXT;

ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_owner_chk" CHECK (
  ("admission_id" IS NULL AND "bill_id" IS NOT NULL AND "visit_id" IS NOT NULL)
  OR ("admission_id" IS NOT NULL AND "bill_id" IS NULL AND "visit_id" IS NULL AND "request_type" = 'REFUND')
);
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_owner_chk"
  CHECK (num_nonnulls("bill_id", "admission_id") = 1);

CREATE UNIQUE INDEX "refund_requests_tenant_id_id_admission_id_key"
  ON "refund_requests"("tenant_id", "id", "admission_id");
CREATE INDEX "refund_requests_admission_idx" ON "refund_requests"("tenant_id", "admission_id");
CREATE INDEX "refunds_admission_idx" ON "refunds"("tenant_id", "admission_id");

ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_admission_fkey"
  FOREIGN KEY ("tenant_id", "admission_id", "branch_id")
  REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_admission_fkey"
  FOREIGN KEY ("tenant_id", "admission_id", "branch_id")
  REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- a refund of a deposit follows a request and a payment of the same admission
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_request_admission_fkey"
  FOREIGN KEY ("tenant_id", "request_id", "admission_id")
  REFERENCES "refund_requests"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_admission_fkey"
  FOREIGN KEY ("tenant_id", "payment_id", "admission_id")
  REFERENCES "payments"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE;
