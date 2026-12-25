-- Asking to cancel an inpatient order (docs/decisions/decisions-inpatient-orders.md, the cancel rule): who may raise
-- asks, an Admin decides. It is a row of ipd_cancel_requests with the order on it; no new table.
--
-- No new grant, role or policy: SELECT and INSERT on the table are table-wide, so they cover the new column, and the
-- column is never updated (the decision keeps to the four columns already granted).
--
-- The replaced functions are those of 20261231160000 and 20261231170100 (their newest), every earlier rule kept.

ALTER TABLE "ipd_cancel_requests" ADD COLUMN "ipd_order_id" TEXT;
ALTER TABLE "ipd_cancel_requests"
  ADD CONSTRAINT "ipd_cancel_requests_order_fkey" FOREIGN KEY ("tenant_id", "ipd_order_id", "admission_id")
    REFERENCES "ipd_orders"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- one waiting request for an admission, and one for each order, each counted apart
DROP INDEX "ipd_cancel_requests_one_waiting_key";
CREATE UNIQUE INDEX "ipd_cancel_requests_one_waiting_key"
  ON "ipd_cancel_requests"("tenant_id", "admission_id")
  WHERE "status" = 'REQUESTED' AND "ipd_order_id" IS NULL;
CREATE UNIQUE INDEX "ipd_cancel_requests_one_waiting_order_key"
  ON "ipd_cancel_requests"("tenant_id", "ipd_order_id")
  WHERE "status" = 'REQUESTED' AND "ipd_order_id" IS NOT NULL;
CREATE INDEX "ipd_cancel_requests_order_idx" ON "ipd_cancel_requests"("tenant_id", "ipd_order_id");

-- From 20261231160000, plus: an order is asked about only while it waits. The scan's work item is locked, so that
-- a scan finished at the same moment either is seen here or finds this request and closes it.
CREATE OR REPLACE FUNCTION ipd_cancel_requests_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_status text;
  o record;
  v_study text;
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'a cancellation is asked for only in a read committed transaction' USING ERRCODE = '23514';
  END IF;
  IF NEW.status <> 'REQUESTED' THEN
    RAISE EXCEPTION 'a cancel request starts waiting' USING ERRCODE = '23514';
  END IF;
  SELECT status::text INTO v_status
    FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admission not found' USING ERRCODE = '23503';
  END IF;
  IF v_status IN ('CANCELLED', 'DISCHARGED') THEN
    RAISE EXCEPTION 'a cancelled or discharged admission takes no cancel request' USING ERRCODE = '23514';
  END IF;
  IF NEW.ipd_order_id IS NOT NULL THEN
    SELECT status, order_id, branch_id INTO o FROM ipd_orders
     WHERE tenant_id = NEW.tenant_id AND id = NEW.ipd_order_id AND admission_id = NEW.admission_id
       FOR SHARE;
    IF NOT FOUND OR o.branch_id <> NEW.branch_id OR o.status <> 'ORDERED' THEN
      RAISE EXCEPTION 'only a waiting order takes a cancel request' USING ERRCODE = '23514';
    END IF;
    SELECT status INTO v_study FROM radiology_studies
     WHERE tenant_id = NEW.tenant_id AND order_id = o.order_id FOR SHARE;
    IF FOUND AND v_study <> 'BILLED' THEN
      RAISE EXCEPTION 'only a waiting order takes a cancel request' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- From 20261231160000, plus the order in what was asked.
CREATE OR REPLACE FUNCTION ipd_cancel_requests_guard_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'a cancel request is decided only in a read committed transaction' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'REQUESTED' THEN
    RAISE EXCEPTION 'a decided cancel request never changes' USING ERRCODE = '23514';
  END IF;
  IF (NEW.id, NEW.tenant_id, NEW.branch_id, NEW.admission_id, NEW.reason, NEW.requested_by,
      NEW.requested_at, NEW.idempotency_key, NEW.ipd_order_id)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.branch_id, OLD.admission_id, OLD.reason, OLD.requested_by,
      OLD.requested_at, OLD.idempotency_key, OLD.ipd_order_id) THEN
    RAISE EXCEPTION 'what was asked is never changed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- From 20261231160000. For an order: APPROVED needs the order cancelled; CLOSED that it no longer waits (cancelled,
-- done or not done), or that the admission has ended.
CREATE OR REPLACE FUNCTION ipd_cancel_requests_decided()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_status text;
  o record;
BEGIN
  SELECT status::text INTO v_status
    FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the admission of the cancel request cannot be read at commit' USING ERRCODE = '23514';
  END IF;
  IF NEW.ipd_order_id IS NULL THEN
    IF NEW.status = 'APPROVED' AND v_status <> 'CANCELLED' THEN
      RAISE EXCEPTION 'an approved cancel request must leave the admission cancelled' USING ERRCODE = '23514';
    END IF;
    IF NEW.status = 'CLOSED' AND v_status NOT IN ('CANCELLED', 'DISCHARGED') THEN
      RAISE EXCEPTION 'a request is closed only for a cancelled or discharged admission' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END IF;
  SELECT status, order_id INTO o FROM ipd_orders WHERE tenant_id = NEW.tenant_id AND id = NEW.ipd_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the order of the cancel request cannot be read at commit' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'APPROVED' AND o.status <> 'CANCELLED' THEN
    RAISE EXCEPTION 'an approved cancel request must leave the order cancelled' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'CLOSED' AND o.status = 'ORDERED' AND v_status NOT IN ('CANCELLED', 'DISCHARGED')
     AND NOT EXISTS (
       SELECT 1 FROM radiology_studies s
        WHERE s.tenant_id = NEW.tenant_id AND s.order_id = o.order_id
          AND s.status IN ('DONE', 'REPORTED', 'NOT_DONE')
     ) THEN
    RAISE EXCEPTION 'a request is closed only for an order that no longer waits' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

-- A finished inpatient scan closes the request that waited on its order. Radiology code never writes the inpatient
-- tables, so the database does it, with the rights the caller already has (the four decision columns).
CREATE FUNCTION radiology_studies_close_cancel_requests()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  UPDATE ipd_cancel_requests r
     SET status = 'CLOSED', decided_by = NEW.technician_id, decided_at = NEW.done_at
    FROM ipd_orders i
   WHERE i.tenant_id = NEW.tenant_id AND i.order_id = NEW.order_id
     AND r.tenant_id = i.tenant_id AND r.ipd_order_id = i.id AND r.status = 'REQUESTED';
  RETURN NULL;
END;
$$;
CREATE TRIGGER radiology_studies_close_cancel_requests AFTER UPDATE ON radiology_studies
  FOR EACH ROW WHEN (NEW.status = 'DONE' AND OLD.status IN ('BILLED', 'IN_PROGRESS') AND NEW.bill_id IS NULL)
  EXECUTE FUNCTION radiology_studies_close_cancel_requests();

-- From 20261231170100, plus: a scan that was marked done with no work item is never cancelled either.
CREATE OR REPLACE FUNCTION ipd_orders_guard_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'an inpatient order is changed only in a read committed transaction' USING ERRCODE = '23514';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['status', 'done_by', 'done_at', 'cancelled_by', 'cancelled_at', 'cancel_reason'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['status', 'done_by', 'done_at', 'cancelled_by', 'cancelled_at', 'cancel_reason']) THEN
    RAISE EXCEPTION 'what was ordered never changes' USING ERRCODE = '23514';
  END IF;
  IF NOT ((OLD.status = 'ORDERED' AND NEW.status IN ('DONE', 'NOT_DONE', 'CANCELLED'))
          OR (OLD.status = 'DONE' AND NEW.status = 'CANCELLED'
              AND (NEW.done_by, NEW.done_at) IS NOT DISTINCT FROM (OLD.done_by, OLD.done_at))) THEN
    RAISE EXCEPTION 'an inpatient order does not move that way' USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'DONE' AND EXISTS (
    SELECT 1 FROM charge_items c
     WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.charge_item_id AND c.category = 'RADIOLOGY'
  ) THEN
    RAISE EXCEPTION 'a scan already done is not cancelled' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'DONE' AND EXISTS (
    SELECT 1 FROM radiology_studies s WHERE s.tenant_id = NEW.tenant_id AND s.order_id = NEW.order_id
  ) THEN
    RAISE EXCEPTION 'a scan on the work list is marked done there' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
