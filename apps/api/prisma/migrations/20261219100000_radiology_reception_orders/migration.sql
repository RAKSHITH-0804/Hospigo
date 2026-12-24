-- Radiology batch 2: a scan raised at the reception WITHOUT a consultation.
--
-- The whole billing chain (bill, receipt, ledger, refund rules, the study of a paid scan) is tied to a visit, so the
-- scan sits on a visit of the new type SCAN_ORDER instead of loosening that chain:
--   * a SCAN_ORDER visit is written already COMPLETED, with no token, no queue time and no consultation start;
--   * its doctor is the referring doctor, or empty for a walk-in (the report then goes to the patient only);
--   * it can only hold INVESTIGATION bills and never a consultation (note), a bill of another kind is refused;
--   * an order may have no doctor only on a SCAN_ORDER visit.
-- radiology_reception_orders keeps who referred, walk-in and emergency; radiology_studies.emergency is copied at billing.
--
-- Grants: SELECT, INSERT to hospigo_app (never UPDATE or DELETE), ALL to hospigo_owner. Forced RLS on tenant_id.

-- 1. The doctor of a visit / order may be empty (only for a SCAN_ORDER visit).
ALTER TABLE "opd_visits" ALTER COLUMN "doctor_profile_id" DROP NOT NULL;
ALTER TABLE "opd_visits" ADD CONSTRAINT "opd_visits_doctor_chk"
  CHECK ("doctor_profile_id" IS NOT NULL OR "visit_type" = 'SCAN_ORDER');
ALTER TABLE "investigation_orders" ALTER COLUMN "doctor_profile_id" DROP NOT NULL;

-- 2. A SCAN_ORDER visit has no token and is COMPLETED from the start; the status checks that demanded a token, a queue
--    time and a consultation start now leave SCAN_ORDER out.
ALTER TABLE "opd_visits" DROP CONSTRAINT "opd_visits_status_token_chk";
ALTER TABLE "opd_visits" DROP CONSTRAINT "opd_visits_status_queued_chk";
ALTER TABLE "opd_visits" DROP CONSTRAINT "opd_visits_started_chk";
ALTER TABLE "opd_visits" ADD CONSTRAINT "opd_visits_status_token_chk" CHECK (
  "visit_type" = 'SCAN_ORDER' OR "status" IN ('AWAITING_PAYMENT', 'CANCELLED') OR "token_no" IS NOT NULL
);
ALTER TABLE "opd_visits" ADD CONSTRAINT "opd_visits_status_queued_chk" CHECK (
  "visit_type" = 'SCAN_ORDER' OR "status" IN ('AWAITING_PAYMENT', 'CANCELLED') OR "queued_at" IS NOT NULL
);
ALTER TABLE "opd_visits" ADD CONSTRAINT "opd_visits_started_chk" CHECK (
  "visit_type" = 'SCAN_ORDER' OR "status" NOT IN ('IN_CONSULTATION', 'COMPLETED') OR "consultation_started_at" IS NOT NULL
);
ALTER TABLE "opd_visits" ADD CONSTRAINT "opd_visits_scan_order_chk" CHECK (
  "visit_type" <> 'SCAN_ORDER'
  OR ("status" = 'COMPLETED' AND "token_no" IS NULL AND "queued_at" IS NULL
      AND "consultation_started_at" IS NULL AND "previous_visit_id" IS NULL)
);

-- 3. A visit starts AWAITING_PAYMENT, except a SCAN_ORDER visit which is written COMPLETED.
CREATE OR REPLACE FUNCTION opd_visits_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_prev record;
BEGIN
  IF NEW.visit_type = 'SCAN_ORDER' THEN
    IF NEW.status <> 'COMPLETED' THEN
      RAISE EXCEPTION 'a scan order visit is written completed' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status <> 'AWAITING_PAYMENT' THEN
    RAISE EXCEPTION 'a visit starts as AWAITING_PAYMENT' USING ERRCODE = '23514';
  END IF;
  IF NEW.previous_visit_id IS NOT NULL THEN
    SELECT patient_id, status INTO v_prev FROM opd_visits
      WHERE tenant_id = NEW.tenant_id AND id = NEW.previous_visit_id;
    IF NOT FOUND OR v_prev.patient_id <> NEW.patient_id OR v_prev.status <> 'COMPLETED' THEN
      RAISE EXCEPTION 'previous visit must be a completed visit of the same patient' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 4. Orders. The doctor's order of a consultation keeps every rule it had (the visit is in consultation, the visit's own
--    doctor orders, an active test with a true name). An order of a SCAN_ORDER visit is written by the reception: the visit is
--    already COMPLETED, the doctor is the referring doctor or empty (a walk-in), and the same test rules apply. An order
--    without a doctor is refused on every other visit. (Based on the latest version of this function, which also lets an
--    amend of a completed note add tests.)
CREATE OR REPLACE FUNCTION investigation_orders_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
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
  SELECT code, name, kind::text AS kind, active INTO c
    FROM charge_items WHERE tenant_id = NEW.tenant_id AND id = NEW.charge_item_id;
  IF NOT FOUND OR c.kind <> 'INVESTIGATION' OR NOT c.active THEN
    RAISE EXCEPTION 'only an active test of the hospital list can be ordered' USING ERRCODE = '23514';
  END IF;
  IF (c.code, c.name) IS DISTINCT FROM (NEW.code_snapshot, NEW.name_snapshot) THEN
    RAISE EXCEPTION 'the test name must be a true copy of the tests list' USING ERRCODE = '23514';
  END IF;
  IF NEW.status <> 'ORDERED' THEN
    RAISE EXCEPTION 'an order always starts as ORDERED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- A SCAN_ORDER visit holds INVESTIGATION bills only and never a consultation (note).
CREATE OR REPLACE FUNCTION scan_order_visit_rules()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_type text;
BEGIN
  IF TG_TABLE_NAME = 'bills' THEN
    SELECT visit_type::text INTO v_type FROM opd_visits WHERE tenant_id = NEW.tenant_id AND id = NEW.visit_id;
    IF v_type = 'SCAN_ORDER' AND NEW.bill_type::text <> 'INVESTIGATION' THEN
      RAISE EXCEPTION 'a scan order visit holds investigation bills only' USING ERRCODE = '23514';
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
CREATE TRIGGER bills_scan_order_rules BEFORE INSERT ON bills
  FOR EACH ROW EXECUTE FUNCTION scan_order_visit_rules();
CREATE TRIGGER consultations_scan_order_rules BEFORE INSERT ON consultations
  FOR EACH ROW EXECUTE FUNCTION scan_order_visit_rules();

-- 5. The reception order: who referred, walk-in, emergency. One per SCAN_ORDER visit.
CREATE TABLE "radiology_reception_orders" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "visit_id" TEXT NOT NULL,
    "referred_by_doctor_profile_id" TEXT,
    "walk_in" BOOLEAN NOT NULL,
    "emergency" BOOLEAN NOT NULL DEFAULT false,
    "idempotency_key" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "radiology_reception_orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "radiology_reception_orders_walk_in_chk" CHECK ("walk_in" = ("referred_by_doctor_profile_id" IS NULL)),
    CONSTRAINT "radiology_reception_orders_key_chk" CHECK (length(btrim("idempotency_key")) > 0)
);
CREATE UNIQUE INDEX "radiology_reception_orders_tenant_id_id_key" ON "radiology_reception_orders"("tenant_id", "id");
CREATE UNIQUE INDEX "radiology_reception_orders_visit_key" ON "radiology_reception_orders"("tenant_id", "visit_id", "branch_id");
CREATE UNIQUE INDEX "radiology_reception_orders_key" ON "radiology_reception_orders"("tenant_id", "idempotency_key");
CREATE INDEX "radiology_reception_orders_branch_idx" ON "radiology_reception_orders"("tenant_id", "branch_id", "created_at");

ALTER TABLE "radiology_reception_orders" ADD CONSTRAINT "radiology_reception_orders_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radiology_reception_orders" ADD CONSTRAINT "radiology_reception_orders_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_reception_orders" ADD CONSTRAINT "radiology_reception_orders_visit_fkey"
  FOREIGN KEY ("tenant_id", "visit_id", "branch_id") REFERENCES "opd_visits"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_reception_orders" ADD CONSTRAINT "radiology_reception_orders_doctor_fkey"
  FOREIGN KEY ("tenant_id", "referred_by_doctor_profile_id") REFERENCES "doctor_profiles"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_reception_orders" ADD CONSTRAINT "radiology_reception_orders_created_by_fkey"
  FOREIGN KEY ("tenant_id", "created_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- append only: no change, no delete
CREATE OR REPLACE FUNCTION radiology_reception_orders_refuse_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  RAISE EXCEPTION 'radiology_reception_orders rows are never changed or deleted' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER radiology_reception_orders_refuse_change BEFORE UPDATE OR DELETE ON radiology_reception_orders
  FOR EACH ROW EXECUTE FUNCTION radiology_reception_orders_refuse_change();
CREATE TRIGGER radiology_reception_orders_refuse_truncate BEFORE TRUNCATE ON radiology_reception_orders
  FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();

ALTER TABLE "radiology_reception_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_reception_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY radiology_reception_orders_app_all ON radiology_reception_orders
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE radiology_reception_orders TO hospigo_app;
GRANT ALL ON TABLE radiology_reception_orders TO hospigo_owner;

-- 6. The emergency flag of a scan (copied from the reception order when the bill is paid); it sorts the work list.
ALTER TABLE "radiology_studies" ADD COLUMN "emergency" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "radiology_studies_emergency_idx" ON "radiology_studies"("tenant_id", "branch_id", "status", "emergency", "created_at");
