-- Radiology R3: the work item of a paid scan, and the rule that a scan which is done is never refunded.
--
--   * radiology_studies: ONE row per scan on a paid bill. It is written in the SAME transaction as the bill (status
--     BILLED), points at the doctor's order, the bill line and the patient, and is moved forward only (BILLED ->
--     IN_PROGRESS -> DONE -> REPORTED; BILLED may go straight to DONE). The identity columns never change. It carries
--     the kind of scan as a snapshot and a nullable pacs_ref as the only room left for a later PACS link.
--   * a refund is refused by the database once a scan of the bill is DONE or REPORTED: on a refund request and again on
--     the money rows, so a request made earlier cannot be approved after the scan was done. It raises a check
--     violation, which the OPD refund code already turns into a clean 409.
--
-- Grants: SELECT, INSERT, UPDATE to hospigo_app (never DELETE), ALL to hospigo_owner. Forced RLS on tenant_id.

CREATE TABLE "radiology_studies" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "visit_id" TEXT NOT NULL,
    "patient_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "bill_id" TEXT NOT NULL,
    "bill_line_id" TEXT NOT NULL,
    "charge_item_id" TEXT NOT NULL,
    "code_snapshot" TEXT NOT NULL,
    "name_snapshot" TEXT NOT NULL,
    "modality" TEXT,
    "contrast_possible" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'BILLED',
    "technician_id" TEXT,
    "started_at" TIMESTAMPTZ(3),
    "done_at" TIMESTAMPTZ(3),
    "reported_at" TIMESTAMPTZ(3),
    "contrast_used" BOOLEAN,
    "pacs_ref" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "radiology_studies_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "radiology_studies_status_chk" CHECK ("status" IN ('BILLED', 'IN_PROGRESS', 'DONE', 'REPORTED')),
    CONSTRAINT "radiology_studies_pacs_ref_chk" CHECK ("pacs_ref" IS NULL OR char_length("pacs_ref") <= 200),
    -- the times follow the status: a scan that is done has a technician and a time
    CONSTRAINT "radiology_studies_done_chk" CHECK (
      "status" NOT IN ('DONE', 'REPORTED') OR ("done_at" IS NOT NULL AND "technician_id" IS NOT NULL)
    ),
    CONSTRAINT "radiology_studies_reported_chk" CHECK ("status" <> 'REPORTED' OR "reported_at" IS NOT NULL)
);
CREATE UNIQUE INDEX "radiology_studies_tenant_id_id_key" ON "radiology_studies"("tenant_id", "id");
CREATE UNIQUE INDEX "radiology_studies_tenant_id_id_branch_id_key" ON "radiology_studies"("tenant_id", "id", "branch_id");
CREATE UNIQUE INDEX "radiology_studies_order_key" ON "radiology_studies"("tenant_id", "order_id");
CREATE UNIQUE INDEX "radiology_studies_bill_line_key" ON "radiology_studies"("tenant_id", "bill_line_id");
CREATE INDEX "radiology_studies_worklist_idx" ON "radiology_studies"("tenant_id", "branch_id", "status", "created_at");
CREATE INDEX "radiology_studies_bill_idx" ON "radiology_studies"("tenant_id", "bill_id");
CREATE INDEX "radiology_studies_visit_idx" ON "radiology_studies"("tenant_id", "visit_id");
CREATE INDEX "radiology_studies_patient_idx" ON "radiology_studies"("tenant_id", "patient_id");

ALTER TABLE "radiology_studies" ADD CONSTRAINT "radiology_studies_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "radiology_studies" ADD CONSTRAINT "radiology_studies_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_studies" ADD CONSTRAINT "radiology_studies_visit_fkey"
  FOREIGN KEY ("tenant_id", "visit_id", "branch_id") REFERENCES "opd_visits"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_studies" ADD CONSTRAINT "radiology_studies_patient_fkey"
  FOREIGN KEY ("tenant_id", "patient_id") REFERENCES "patients"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_studies" ADD CONSTRAINT "radiology_studies_order_fkey"
  FOREIGN KEY ("tenant_id", "order_id") REFERENCES "investigation_orders"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_studies" ADD CONSTRAINT "radiology_studies_bill_fkey"
  FOREIGN KEY ("tenant_id", "bill_id", "branch_id") REFERENCES "bills"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_studies" ADD CONSTRAINT "radiology_studies_bill_line_fkey"
  FOREIGN KEY ("tenant_id", "bill_line_id") REFERENCES "bill_lines"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_studies" ADD CONSTRAINT "radiology_studies_charge_item_fkey"
  FOREIGN KEY ("tenant_id", "charge_item_id") REFERENCES "charge_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "radiology_studies" ADD CONSTRAINT "radiology_studies_technician_fkey"
  FOREIGN KEY ("tenant_id", "technician_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A scan moves forward only; who, what and where it is about never change after the first write.
CREATE FUNCTION radiology_studies_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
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
  old_rank := CASE OLD.status WHEN 'BILLED' THEN 1 WHEN 'IN_PROGRESS' THEN 2 WHEN 'DONE' THEN 3 ELSE 4 END;
  new_rank := CASE NEW.status WHEN 'BILLED' THEN 1 WHEN 'IN_PROGRESS' THEN 2 WHEN 'DONE' THEN 3 ELSE 4 END;
  IF new_rank < old_rank THEN
    RAISE EXCEPTION 'radiology: a scan never goes back a step' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status = 'REPORTED' AND OLD.status <> 'DONE' AND OLD.status <> 'REPORTED' THEN
    RAISE EXCEPTION 'radiology: only a scan that is done can be reported' USING ERRCODE = 'restrict_violation';
  END IF;
  -- money already given back for the bill means the scan will not be done (the refund check below is the other half:
  -- together they leave no way for a scan to be done AND refunded, even with both requests at the same moment)
  IF NEW.status = 'DONE' AND OLD.status IN ('BILLED', 'IN_PROGRESS') AND EXISTS (
    SELECT 1 FROM refunds r WHERE r.tenant_id = NEW.tenant_id AND r.bill_id = NEW.bill_id
  ) THEN
    RAISE EXCEPTION 'radiology: money was refunded for this bill, the scan cannot be done' USING ERRCODE = 'restrict_violation';
  END IF;
  -- what the technician recorded is not rewritten once the scan is done
  IF OLD.status IN ('DONE', 'REPORTED') AND (
       NEW.technician_id IS DISTINCT FROM OLD.technician_id
       OR NEW.done_at IS DISTINCT FROM OLD.done_at
       OR NEW.contrast_used IS DISTINCT FROM OLD.contrast_used) THEN
    RAISE EXCEPTION 'radiology: a finished scan cannot be rewritten' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER radiology_studies_guard BEFORE UPDATE ON radiology_studies FOR EACH ROW EXECUTE FUNCTION radiology_studies_guard();

CREATE FUNCTION radiology_studies_refuse_delete() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  RAISE EXCEPTION 'radiology: a scan record is never deleted' USING ERRCODE = 'restrict_violation';
END;
$$;
CREATE TRIGGER radiology_studies_refuse_delete BEFORE DELETE ON radiology_studies FOR EACH ROW EXECUTE FUNCTION radiology_studies_refuse_delete();
CREATE TRIGGER radiology_studies_refuse_truncate BEFORE TRUNCATE ON radiology_studies FOR EACH STATEMENT EXECUTE FUNCTION radiology_refuse_truncate();

-- No refund once a scan of the bill is done. A check violation (23514) is what the OPD refund code turns into a 409.
CREATE FUNCTION radiology_refuse_refund_after_scan() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  -- take the scan rows first (a shared row lock held to the end of this transaction): a scan being finished at the same
  -- moment either commits first (then this sees it DONE and refuses) or waits for this refund (then its own check refuses)
  PERFORM 1 FROM radiology_studies s WHERE s.tenant_id = NEW.tenant_id AND s.bill_id = NEW.bill_id FOR SHARE;
  IF EXISTS (
    SELECT 1 FROM radiology_studies s
    WHERE s.tenant_id = NEW.tenant_id AND s.bill_id = NEW.bill_id AND s.status IN ('DONE', 'REPORTED')
  ) THEN
    RAISE EXCEPTION 'radiology: the scan is done, refund not allowed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER radiology_refund_requests_after_scan BEFORE INSERT ON refund_requests FOR EACH ROW EXECUTE FUNCTION radiology_refuse_refund_after_scan();
CREATE TRIGGER radiology_refunds_after_scan BEFORE INSERT ON refunds FOR EACH ROW EXECUTE FUNCTION radiology_refuse_refund_after_scan();

ALTER TABLE "radiology_studies" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "radiology_studies" FORCE ROW LEVEL SECURITY;
CREATE POLICY radiology_studies_app_all ON radiology_studies
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE ON TABLE radiology_studies TO hospigo_app;
GRANT ALL ON TABLE radiology_studies TO hospigo_owner;
