-- Inpatient orders (docs/ipd/orders-plan.md): a test or scan raised from the patient's file and charged to the
-- admission.
--
-- The order is an investigation order of the new status ON_ADMISSION on a finished SCAN_ORDER visit (no bill, never
-- billed), one ipd_orders row each with the price copied onto it, a scan's work item with no bill, and one charge of
-- source ORDER. Cancel and "not done" mark the order and add a reversal line; nothing is ever deleted.
--
-- Grants (the owner's approval, the same pattern as the other IPD tables): SELECT, INSERT and UPDATE of the status,
-- done and cancel columns of ipd_orders to hospigo_app, ALL to hospigo_owner, nothing for HQ or patients, no DELETE.
-- Forced row level security. No other grant, role or policy.
--
-- Every replaced function is the newest earlier definition with every earlier rule kept.

CREATE TABLE "ipd_orders" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "admission_id" TEXT NOT NULL,
    "visit_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "charge_item_id" TEXT NOT NULL,
    "doctor_profile_id" TEXT NOT NULL,
    "note" TEXT,
    "emergency" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'ORDERED',
    "price_paise" INTEGER NOT NULL,
    "ordered_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "done_by" TEXT,
    "done_at" TIMESTAMPTZ(3),
    "cancelled_by" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    CONSTRAINT "ipd_orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_orders_status_chk" CHECK ("status" IN ('ORDERED', 'DONE', 'NOT_DONE', 'CANCELLED')),
    CONSTRAINT "ipd_orders_price_chk" CHECK ("price_paise" BETWEEN 0 AND 1000000000),
    CONSTRAINT "ipd_orders_note_chk" CHECK ("note" IS NULL OR char_length("note") <= 300),
    CONSTRAINT "ipd_orders_key_chk" CHECK (length(btrim("idempotency_key")) > 0),
    CONSTRAINT "ipd_orders_done_chk" CHECK (
      ("done_by" IS NULL) = ("done_at" IS NULL)
      AND ("status" <> 'DONE' OR "done_by" IS NOT NULL)
      AND ("status" NOT IN ('ORDERED', 'NOT_DONE') OR "done_by" IS NULL)
    ),
    CONSTRAINT "ipd_orders_cancel_chk" CHECK (
      CASE WHEN "status" IN ('NOT_DONE', 'CANCELLED') THEN
        "cancelled_by" IS NOT NULL AND "cancelled_at" IS NOT NULL
        AND length(btrim(coalesce("cancel_reason", ''))) > 0 AND char_length("cancel_reason") <= 160
      ELSE "cancelled_by" IS NULL AND "cancelled_at" IS NULL AND "cancel_reason" IS NULL
      END
    )
);
CREATE UNIQUE INDEX "ipd_orders_tenant_id_id_key" ON "ipd_orders"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_orders_tenant_id_id_admission_id_key" ON "ipd_orders"("tenant_id", "id", "admission_id");
CREATE UNIQUE INDEX "ipd_orders_order_key" ON "ipd_orders"("tenant_id", "order_id");
CREATE UNIQUE INDEX "ipd_orders_idempotency_key" ON "ipd_orders"("tenant_id", "idempotency_key", "charge_item_id");
CREATE INDEX "ipd_orders_admission_idx" ON "ipd_orders"("tenant_id", "admission_id", "created_at");
CREATE INDEX "ipd_orders_branch_idx" ON "ipd_orders"("tenant_id", "branch_id", "status");
CREATE INDEX "ipd_orders_visit_idx" ON "ipd_orders"("tenant_id", "visit_id");

ALTER TABLE "ipd_orders"
  ADD CONSTRAINT "ipd_orders_tenant_id_fkey" FOREIGN KEY ("tenant_id")
    REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_orders_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id")
    REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_orders_admission_fkey" FOREIGN KEY ("tenant_id", "admission_id", "branch_id")
    REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_orders_visit_fkey" FOREIGN KEY ("tenant_id", "visit_id", "branch_id")
    REFERENCES "opd_visits"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_orders_order_fkey" FOREIGN KEY ("tenant_id", "order_id")
    REFERENCES "investigation_orders"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_orders_charge_item_fkey" FOREIGN KEY ("tenant_id", "charge_item_id")
    REFERENCES "charge_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_orders_doctor_fkey" FOREIGN KEY ("tenant_id", "doctor_profile_id")
    REFERENCES "doctor_profiles"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_orders_ordered_by_fkey" FOREIGN KEY ("tenant_id", "ordered_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_orders_done_by_fkey" FOREIGN KEY ("tenant_id", "done_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_orders_cancelled_by_fkey" FOREIGN KEY ("tenant_id", "cancelled_by")
    REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A new order: the admission is open and locked; the visit, its test row, the patient and the branch are the
-- admission's own.
CREATE FUNCTION ipd_orders_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  a record;
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'an inpatient order is written only in a read committed transaction' USING ERRCODE = '23514';
  END IF;
  SELECT status::text AS status, patient_id, branch_id INTO a
    FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id FOR NO KEY UPDATE;
  IF NOT FOUND OR a.status IN ('CANCELLED', 'DISCHARGED') OR a.branch_id <> NEW.branch_id THEN
    RAISE EXCEPTION 'an inpatient order needs an open admission of this branch' USING ERRCODE = '23514';
  END IF;
  IF NEW.status <> 'ORDERED' THEN
    RAISE EXCEPTION 'an inpatient order starts as ORDERED' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM investigation_orders o
      JOIN opd_visits v ON v.tenant_id = o.tenant_id AND v.id = o.visit_id
     WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.order_id AND o.visit_id = NEW.visit_id
       AND o.status = 'ON_ADMISSION' AND o.charge_item_id = NEW.charge_item_id
       AND o.branch_id = NEW.branch_id AND v.branch_id = NEW.branch_id AND v.patient_id = a.patient_id
       AND v.visit_type = 'SCAN_ORDER' AND v.doctor_profile_id = NEW.doctor_profile_id
  ) THEN
    RAISE EXCEPTION 'the order, its visit and its test are of the admitted patient' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ipd_orders_guard_insert BEFORE INSERT ON ipd_orders
  FOR EACH ROW EXECUTE FUNCTION ipd_orders_guard_insert();

-- ORDERED moves to DONE (a test with no work item), NOT_DONE or CANCELLED; DONE only to CANCELLED. The rest is fixed.
CREATE FUNCTION ipd_orders_guard_update()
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
  IF NEW.status = 'DONE' AND EXISTS (
    SELECT 1 FROM radiology_studies s WHERE s.tenant_id = NEW.tenant_id AND s.order_id = NEW.order_id
  ) THEN
    RAISE EXCEPTION 'a scan on the work list is marked done there' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ipd_orders_guard_update BEFORE UPDATE ON ipd_orders
  FOR EACH ROW EXECUTE FUNCTION ipd_orders_guard_update();
CREATE TRIGGER ipd_orders_refuse_delete BEFORE DELETE ON ipd_orders
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_orders_refuse_truncate BEFORE TRUNCATE ON ipd_orders
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();

ALTER TABLE "ipd_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_orders_app_all ON ipd_orders
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE ipd_orders TO hospigo_app;
GRANT UPDATE ("status", "done_by", "done_at", "cancelled_by", "cancelled_at", "cancel_reason")
  ON TABLE ipd_orders TO hospigo_app;
GRANT ALL ON TABLE ipd_orders TO hospigo_owner;

-- The test row of an inpatient order: ON_ADMISSION, never billed, never not taken. The update guard of
-- 20261121090000 already refuses any change of a row that is not ORDERED.
ALTER TABLE "investigation_orders" DROP CONSTRAINT "investigation_orders_status_chk";
ALTER TABLE "investigation_orders" ADD CONSTRAINT "investigation_orders_status_chk" CHECK (
  ("status" IN ('ORDERED', 'ON_ADMISSION') AND "bill_line_id" IS NULL AND "not_taken_reason" IS NULL
    AND "resolved_by" IS NULL AND "resolved_at" IS NULL)
  OR ("status" = 'BILLED' AND "bill_line_id" IS NOT NULL AND "not_taken_reason" IS NULL
    AND "resolved_by" IS NOT NULL AND "resolved_at" IS NOT NULL)
  OR ("status" = 'NOT_TAKEN' AND "bill_line_id" IS NULL
    AND length(btrim(coalesce("not_taken_reason", ''))) > 0
    AND length("not_taken_reason") <= 500
    AND "resolved_by" IS NOT NULL AND "resolved_at" IS NOT NULL)
);

-- From 20261231150100, plus ON_ADMISSION on a visit of its own.
CREATE OR REPLACE FUNCTION investigation_orders_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v record;
  d record;
  c record;
BEGIN
  -- FOR SHARE: the visit cannot move on while the order is being written.
  SELECT status::text AS status, visit_type::text AS visit_type, doctor_profile_id INTO v
    FROM opd_visits WHERE tenant_id = NEW.tenant_id AND id = NEW.visit_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tests can only be ordered while the visit is in consultation' USING ERRCODE = '23514';
  END IF;
  IF v.visit_type = 'SCAN_ORDER' THEN
    -- raised by the reception on a visit that is already COMPLETED: the doctor is the referring doctor, or empty
    IF v.doctor_profile_id IS DISTINCT FROM NEW.doctor_profile_id THEN
      RAISE EXCEPTION 'a scan order carries the referring doctor of the visit' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.doctor_profile_id IS NULL THEN
      RAISE EXCEPTION 'an order needs the ordering doctor' USING ERRCODE = '23514';
    END IF;
    IF v.doctor_profile_id <> NEW.doctor_profile_id THEN
      RAISE EXCEPTION 'tests are ordered by the doctor of the visit' USING ERRCODE = '23514';
    END IF;
    IF v.status = 'IN_CONSULTATION' THEN
      SELECT user_id INTO d FROM doctor_profiles WHERE tenant_id = NEW.tenant_id AND id = NEW.doctor_profile_id;
      IF NOT FOUND OR d.user_id <> NEW.ordered_by THEN
        RAISE EXCEPTION 'tests are ordered by the doctor of the visit' USING ERRCODE = '23514';
      END IF;
    ELSIF v.status = 'COMPLETED' AND current_setting('app.amend_tests', true) = 'on' THEN
      NULL; -- an amend of the completed note adds the test (ordered_by is the person who amended)
    ELSE
      RAISE EXCEPTION 'tests can only be ordered while the visit is in consultation' USING ERRCODE = '23514';
    END IF;
  END IF;
  -- FOR SHARE: the item cannot become a procedure while the order is being written.
  SELECT code, name, kind::text AS kind, active INTO c
    FROM charge_items WHERE tenant_id = NEW.tenant_id AND id = NEW.charge_item_id FOR SHARE;
  IF NOT FOUND OR c.kind <> 'INVESTIGATION' OR NOT c.active THEN
    RAISE EXCEPTION 'only an active test of the hospital list can be ordered' USING ERRCODE = '23514';
  END IF;
  IF (c.code, c.name) IS DISTINCT FROM (NEW.code_snapshot, NEW.name_snapshot) THEN
    RAISE EXCEPTION 'the test name must be a true copy of the tests list' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'ON_ADMISSION' THEN
    -- an inpatient order sits on its own finished scan order visit, which no bill may ever touch
    IF v.visit_type <> 'SCAN_ORDER' OR EXISTS (
      SELECT 1 FROM bills b WHERE b.tenant_id = NEW.tenant_id AND b.visit_id = NEW.visit_id
    ) OR EXISTS (
      SELECT 1 FROM investigation_orders o
       WHERE o.tenant_id = NEW.tenant_id AND o.visit_id = NEW.visit_id AND o.status <> 'ON_ADMISSION'
    ) THEN
      RAISE EXCEPTION 'an inpatient order sits on a visit of its own' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.status <> 'ORDERED' THEN
    RAISE EXCEPTION 'an order always starts as ORDERED' USING ERRCODE = '23514';
  ELSIF v.visit_type = 'SCAN_ORDER' AND EXISTS (
    SELECT 1 FROM investigation_orders o
     WHERE o.tenant_id = NEW.tenant_id AND o.visit_id = NEW.visit_id AND o.status = 'ON_ADMISSION'
  ) THEN
    RAISE EXCEPTION 'an inpatient order visit takes no outpatient order' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
-- From 20261219100000, plus: no bill on an inpatient order visit (search path of 20261231130000 kept).
CREATE OR REPLACE FUNCTION scan_order_visit_rules()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_type text;
BEGIN
  IF TG_TABLE_NAME = 'bills' THEN
    SELECT visit_type::text INTO v_type FROM opd_visits WHERE tenant_id = NEW.tenant_id AND id = NEW.visit_id;
    IF v_type = 'SCAN_ORDER' AND NEW.bill_type::text <> 'INVESTIGATION' THEN
      RAISE EXCEPTION 'a scan order visit holds investigation bills only' USING ERRCODE = '23514';
    END IF;
    IF v_type = 'SCAN_ORDER' AND EXISTS (
      SELECT 1 FROM investigation_orders o
       WHERE o.tenant_id = NEW.tenant_id AND o.visit_id = NEW.visit_id AND o.status = 'ON_ADMISSION'
    ) THEN
      RAISE EXCEPTION 'an inpatient order visit is never billed at the counter' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT visit_type::text INTO v_type FROM opd_visits WHERE tenant_id = NEW.tenant_id AND id = NEW.visit_id;
    IF v_type = 'SCAN_ORDER' THEN
      RAISE EXCEPTION 'a scan order visit has no consultation' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
-- A scan's work item: no bill and no line only for an inpatient order, and NOT_DONE only for such a one.
ALTER TABLE "radiology_studies" ALTER COLUMN "bill_id" DROP NOT NULL;
ALTER TABLE "radiology_studies" ALTER COLUMN "bill_line_id" DROP NOT NULL;
ALTER TABLE "radiology_studies" DROP CONSTRAINT "radiology_studies_status_chk";
ALTER TABLE "radiology_studies" ADD CONSTRAINT "radiology_studies_status_chk"
  CHECK ("status" IN ('BILLED', 'IN_PROGRESS', 'DONE', 'REPORTED', 'NOT_DONE'));
ALTER TABLE "radiology_studies" ADD CONSTRAINT "radiology_studies_bill_pair_chk"
  CHECK (("bill_id" IS NULL) = ("bill_line_id" IS NULL));

CREATE FUNCTION radiology_studies_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.status = 'NOT_DONE' THEN
    RAISE EXCEPTION 'radiology: a scan is not created as not done' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.bill_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM ipd_orders i
      JOIN ipd_admissions a ON a.tenant_id = i.tenant_id AND a.id = i.admission_id
     WHERE i.tenant_id = NEW.tenant_id AND i.order_id = NEW.order_id AND i.status = 'ORDERED'
       AND i.visit_id = NEW.visit_id AND i.branch_id = NEW.branch_id
       AND i.charge_item_id = NEW.charge_item_id AND a.patient_id = NEW.patient_id
  ) THEN
    RAISE EXCEPTION 'radiology: a scan without a bill needs an inpatient order' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER radiology_studies_guard_insert BEFORE INSERT ON radiology_studies
  FOR EACH ROW EXECUTE FUNCTION radiology_studies_guard_insert();

-- From 20261216120000, plus NOT_DONE (search path of 20261231130000 kept).
CREATE OR REPLACE FUNCTION radiology_studies_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  old_rank INT;
  new_rank INT;
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.visit_id IS DISTINCT FROM OLD.visit_id
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.order_id IS DISTINCT FROM OLD.order_id
     OR NEW.bill_id IS DISTINCT FROM OLD.bill_id
     OR NEW.bill_line_id IS DISTINCT FROM OLD.bill_line_id
     OR NEW.charge_item_id IS DISTINCT FROM OLD.charge_item_id
     OR NEW.code_snapshot IS DISTINCT FROM OLD.code_snapshot
     OR NEW.name_snapshot IS DISTINCT FROM OLD.name_snapshot THEN
    RAISE EXCEPTION 'radiology: the identity of a scan cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  -- "not done" (inpatient orders only): from waiting or started, never for a billed scan, and final
  IF OLD.status = 'NOT_DONE' THEN
    RAISE EXCEPTION 'radiology: a scan marked not done does not change' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = 'NOT_DONE' THEN
    IF OLD.bill_id IS NOT NULL OR OLD.status NOT IN ('BILLED', 'IN_PROGRESS') THEN
      RAISE EXCEPTION 'radiology: only a waiting or started inpatient scan is marked not done'
        USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  old_rank := CASE OLD.status WHEN 'BILLED' THEN 1 WHEN 'IN_PROGRESS' THEN 2 WHEN 'DONE' THEN 3 ELSE 4 END;
  new_rank := CASE NEW.status WHEN 'BILLED' THEN 1 WHEN 'IN_PROGRESS' THEN 2 WHEN 'DONE' THEN 3 ELSE 4 END;
  IF new_rank < old_rank THEN
    RAISE EXCEPTION 'radiology: a scan never goes back a step' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = 'REPORTED' AND OLD.status <> 'DONE' AND OLD.status <> 'REPORTED' THEN
    RAISE EXCEPTION 'radiology: only a scan that is done can be reported' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = 'DONE' AND OLD.status IN ('BILLED', 'IN_PROGRESS') AND EXISTS (
    SELECT 1 FROM refunds r WHERE r.tenant_id = NEW.tenant_id AND r.bill_id = NEW.bill_id
  ) THEN
    RAISE EXCEPTION 'radiology: money was refunded for this bill, the scan cannot be done' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = 'REPORTED' AND OLD.status = 'DONE' AND NOT EXISTS (
    SELECT 1 FROM radiology_reports r WHERE r.tenant_id = NEW.tenant_id AND r.study_id = NEW.id AND r.is_current
  ) THEN
    RAISE EXCEPTION 'radiology: a scan is reported only with a report on record' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status IN ('DONE', 'REPORTED') AND (
       NEW.technician_id IS DISTINCT FROM OLD.technician_id
       OR NEW.done_at IS DISTINCT FROM OLD.done_at
       OR NEW.contrast_used IS DISTINCT FROM OLD.contrast_used) THEN
    RAISE EXCEPTION 'radiology: a finished scan cannot be rewritten' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
-- The charge of an order. One CHARGE per order; a reversal carries the order too.
ALTER TABLE "ipd_charges" ADD COLUMN "ipd_order_id" TEXT;
ALTER TABLE "ipd_charges"
  ADD CONSTRAINT "ipd_charges_order_fkey" FOREIGN KEY ("tenant_id", "ipd_order_id", "admission_id")
    REFERENCES "ipd_orders"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_charges_order_chk" CHECK (
    ("source" = 'ORDER') = ("ipd_order_id" IS NOT NULL)
    AND ("source" = 'ORDER') = ("kind" = 'INVESTIGATION')
    AND ("source" <> 'ORDER' OR "quantity" = 1)
  );
CREATE UNIQUE INDEX "ipd_charges_order_key"
  ON "ipd_charges"("tenant_id", "ipd_order_id") WHERE "entry_type" = 'CHARGE';
CREATE INDEX "ipd_charges_order_idx" ON "ipd_charges"("tenant_id", "ipd_order_id");

CREATE FUNCTION ipd_charges_guard_order()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  a record;
  o record;
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'an order charge is written only in a read committed transaction' USING ERRCODE = '23514';
  END IF;
  SELECT status::text AS status INTO a
    FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id FOR NO KEY UPDATE;
  IF a.status IN ('CANCELLED', 'DISCHARGED') THEN
    RAISE EXCEPTION 'a closed admission takes no order charge' USING ERRCODE = '23514';
  END IF;
  SELECT status, price_paise INTO o FROM ipd_orders
   WHERE tenant_id = NEW.tenant_id AND id = NEW.ipd_order_id AND admission_id = NEW.admission_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'an order charge belongs to an order of this admission' USING ERRCODE = '23514';
  END IF;
  IF NEW.entry_type = 'CHARGE' THEN
    IF o.status <> 'ORDERED' OR NEW.unit_price_paise <> o.price_paise THEN
      RAISE EXCEPTION 'an order is charged at its own price when it is raised' USING ERRCODE = '23514';
    END IF;
  ELSIF o.status NOT IN ('CANCELLED', 'NOT_DONE') OR NOT EXISTS (
    SELECT 1 FROM ipd_charges c
     WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.reverses_id AND c.ipd_order_id = NEW.ipd_order_id
  ) THEN
    RAISE EXCEPTION 'an order charge is taken back only with its order' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ipd_charges_guard_order BEFORE INSERT ON ipd_charges
  FOR EACH ROW WHEN (NEW.source = 'ORDER') EXECUTE FUNCTION ipd_charges_guard_order();

-- At COMMIT: a live priced order has exactly one live charge, a cancelled or not-done one has none, and its scan is
-- on the work list exactly while the order stands. One trigger function for both tables: the application may not
-- call a function, and no grant is added for it.
CREATE FUNCTION ipd_order_checked()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  target text;
  o record;
  written bigint;
  live bigint;
  owed bigint;
  stands boolean;
BEGIN
  target := to_jsonb(NEW) ->> (CASE TG_TABLE_NAME WHEN 'ipd_charges' THEN 'ipd_order_id' ELSE 'id' END);
  SELECT status, price_paise, order_id INTO o FROM ipd_orders WHERE tenant_id = NEW.tenant_id AND id = target;
  -- an unreadable order (another hospital's setting at commit) is refused
  IF NOT FOUND THEN
    RAISE EXCEPTION 'inpatient order not found' USING ERRCODE = '23514';
  END IF;
  stands := o.status IN ('ORDERED', 'DONE');
  owed := CASE WHEN o.price_paise > 0 THEN 1 ELSE 0 END;
  SELECT count(*), count(*) FILTER (WHERE u.id IS NULL) INTO written, live
    FROM ipd_charges c
    LEFT JOIN ipd_charges u ON u.tenant_id = c.tenant_id AND u.reverses_id = c.id
   WHERE c.tenant_id = NEW.tenant_id AND c.ipd_order_id = target AND c.entry_type = 'CHARGE';
  IF written <> owed OR live <> (CASE WHEN stands THEN owed ELSE 0 END) THEN
    RAISE EXCEPTION 'an inpatient order and its charge are written together' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM radiology_studies s
     WHERE s.tenant_id = NEW.tenant_id AND s.order_id = o.order_id AND (s.status = 'NOT_DONE') = stands
  ) THEN
    RAISE EXCEPTION 'a cancelled order leaves the work list with it' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER ipd_orders_checked AFTER INSERT OR UPDATE ON ipd_orders
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ipd_order_checked();
CREATE CONSTRAINT TRIGGER ipd_charges_order_checked AFTER INSERT ON ipd_charges
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.source = 'ORDER') EXECUTE FUNCTION ipd_order_checked();

-- At COMMIT: a scan marked not done belongs to an order marked so.
CREATE FUNCTION radiology_studies_order_check()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM ipd_orders i
     WHERE i.tenant_id = NEW.tenant_id AND i.order_id = NEW.order_id AND i.status IN ('CANCELLED', 'NOT_DONE')
  ) THEN
    RAISE EXCEPTION 'radiology: not done is written with its inpatient order' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER radiology_studies_order_check AFTER UPDATE ON radiology_studies
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.status = 'NOT_DONE')
  EXECUTE FUNCTION radiology_studies_order_check();

-- At COMMIT: a test row of status ON_ADMISSION has its inpatient order.
CREATE FUNCTION investigation_orders_admission_check()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ipd_orders i WHERE i.tenant_id = NEW.tenant_id AND i.order_id = NEW.id) THEN
    RAISE EXCEPTION 'a test on admission needs its inpatient order' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER investigation_orders_admission_check AFTER INSERT ON investigation_orders
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.status = 'ON_ADMISSION')
  EXECUTE FUNCTION investigation_orders_admission_check();

-- From 20261231150100, plus: a waiting inpatient order keeps the item a lab test.
CREATE OR REPLACE FUNCTION charge_items_guard_kind()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION 'an item changes type only in a read committed transaction' USING ERRCODE = '23514';
  END IF;
  IF OLD.kind::text <> 'INVESTIGATION' OR NEW.kind::text <> 'PROCEDURE' OR OLD.category::text <> 'LAB' THEN
    RAISE EXCEPTION 'the type of an item only changes from a lab test to a procedure' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM investigation_orders o
     WHERE o.tenant_id = OLD.tenant_id AND o.charge_item_id = OLD.id AND o.status = 'ORDERED'
  ) THEN
    RAISE EXCEPTION 'an item with a waiting OPD order keeps its type' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM ipd_orders o
     WHERE o.tenant_id = OLD.tenant_id AND o.charge_item_id = OLD.id AND o.status = 'ORDERED'
  ) THEN
    RAISE EXCEPTION 'an item with a waiting inpatient order keeps its type' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
-- From 20261231150100, with new lines for procedures only. A take back still matches any older line.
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
    SELECT reverses_id, kind, tally_date, doctor_profile_id, quantity, charge_item_id INTO target
      FROM ipd_tally_entries WHERE tenant_id = NEW.tenant_id AND id = NEW.reverses_id;
    IF NOT FOUND OR target.reverses_id IS NOT NULL
       OR (target.kind, target.tally_date, target.doctor_profile_id, target.quantity, target.charge_item_id)
          IS DISTINCT FROM
          (NEW.kind, NEW.tally_date, NEW.doctor_profile_id, NEW.quantity, NEW.charge_item_id) THEN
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