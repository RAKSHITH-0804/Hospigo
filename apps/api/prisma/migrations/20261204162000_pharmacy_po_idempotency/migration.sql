-- Pharmacy hardening (independent audit finding L1): creating a purchase order is a write like the others, so it carries
-- an idempotency key (unique per hospital) and a hash of the request. The same key with the same request answers the
-- order that was made; the same key with another request is refused. A double click no longer makes two drafts.
--
-- Orders that exist already get a key of their own (legacy-<id>) and an empty hash; they are never replayed.
-- The guard trigger now also keeps the key and the hash from changing. No grant changes (INSERT is already granted).

ALTER TABLE "pharmacy_purchase_orders" ADD COLUMN "idempotency_key" TEXT;
ALTER TABLE "pharmacy_purchase_orders" ADD COLUMN "request_hash" TEXT;

ALTER TABLE "pharmacy_purchase_orders" DISABLE TRIGGER "pharmacy_purchase_orders_bu";
UPDATE "pharmacy_purchase_orders"
   SET "idempotency_key" = 'legacy-' || "id", "request_hash" = repeat('0', 64)
 WHERE "idempotency_key" IS NULL;
ALTER TABLE "pharmacy_purchase_orders" ENABLE TRIGGER "pharmacy_purchase_orders_bu";

ALTER TABLE "pharmacy_purchase_orders" ALTER COLUMN "idempotency_key" SET NOT NULL;
ALTER TABLE "pharmacy_purchase_orders" ALTER COLUMN "request_hash" SET NOT NULL;
ALTER TABLE "pharmacy_purchase_orders"
  ADD CONSTRAINT "pharmacy_purchase_orders_key_chk" CHECK (char_length("idempotency_key") BETWEEN 8 AND 80),
  ADD CONSTRAINT "pharmacy_purchase_orders_hash_chk" CHECK (char_length("request_hash") = 64);
CREATE UNIQUE INDEX "pharmacy_purchase_orders_idempotency_key"
  ON "pharmacy_purchase_orders"("tenant_id", "idempotency_key");

CREATE OR REPLACE FUNCTION pharmacy_purchase_orders_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.branch_id <> OLD.branch_id
     OR NEW.number <> OLD.number OR NEW.financial_year <> OLD.financial_year
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at
     OR NEW.idempotency_key <> OLD.idempotency_key OR NEW.request_hash <> OLD.request_hash THEN
    RAISE EXCEPTION 'pharmacy_purchase_orders: identity, number and creator never change' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('RECEIVED', 'CANCELLED') THEN
    RAISE EXCEPTION 'pharmacy_purchase_orders: a finished order does not change' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = OLD.status THEN
    IF OLD.status <> 'DRAFT' AND (NEW.note IS DISTINCT FROM OLD.note OR NEW.expected_date IS DISTINCT FROM OLD.expected_date
                                  OR NEW.supplier_id <> OLD.supplier_id) THEN
      RAISE EXCEPTION 'pharmacy_purchase_orders: only a draft order is edited' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT (
       (OLD.status = 'DRAFT' AND NEW.status IN ('PENDING_APPROVAL', 'SENT', 'CANCELLED'))
    OR (OLD.status = 'PENDING_APPROVAL' AND NEW.status IN ('DRAFT', 'SENT', 'CANCELLED'))
    OR (OLD.status = 'SENT' AND NEW.status IN ('PART_RECEIVED', 'RECEIVED', 'CANCELLED'))
    OR (OLD.status = 'PART_RECEIVED' AND NEW.status = 'RECEIVED')
  ) THEN
    RAISE EXCEPTION 'pharmacy_purchase_orders: status cannot move from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'CANCELLED' AND EXISTS (
       SELECT 1 FROM pharmacy_po_receipt_lines r
         JOIN pharmacy_purchase_order_lines l ON l.tenant_id = r.tenant_id AND l.id = r.po_line_id
        WHERE l.tenant_id = OLD.tenant_id AND l.po_id = OLD.id) THEN
    RAISE EXCEPTION 'pharmacy_purchase_orders: an order with goods received cannot be cancelled' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.supplier_id <> OLD.supplier_id OR NEW.note IS DISTINCT FROM OLD.note OR NEW.expected_date IS DISTINCT FROM OLD.expected_date THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'pharmacy_purchase_orders: only a draft order is edited' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
