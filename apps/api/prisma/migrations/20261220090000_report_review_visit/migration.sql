-- Radiology batch 2, item F: the "Report review" visit.
--
-- After a consultation the doctor orders a scan; the patient comes back (often the same day) with the report. The old visit
-- is COMPLETED and locked, so the reception or a nurse raises a visit of the new type REPORT_REVIEW that is linked to the
-- earlier visit and never reopens it:
--   * no token, no fee, no consultation bill;
--   * written already WAITING (it has no payment to wait for), with its queue time, for the doctor of the earlier visit;
--   * allowed only after a REPORTED scan of an earlier completed consultation (NEW or FOLLOW_UP, same patient, same doctor,
--     same branch); the free-days window is checked by the API, the rest here;
--   * one review per earlier visit (a cancelled one does not count).
-- Everything else about a visit stays as it was: the token check is loosened for REPORT_REVIEW only, the queued and started
-- checks and the queue gate (a visit joins the queue only after its consultation bill is paid) still apply to every other
-- type, and REPORT_REVIEW satisfies the queued and started checks itself (queue time at creation, start time at the start).

-- 1. The token check leaves REPORT_REVIEW out (SCAN_ORDER was already left out).
ALTER TABLE "opd_visits" DROP CONSTRAINT "opd_visits_status_token_chk";
ALTER TABLE "opd_visits" ADD CONSTRAINT "opd_visits_status_token_chk" CHECK (
  "visit_type" IN ('SCAN_ORDER', 'REPORT_REVIEW')
  OR "status" IN ('AWAITING_PAYMENT', 'CANCELLED')
  OR "token_no" IS NOT NULL
);

-- 1b. Only a FOLLOW_UP visit could link to an earlier visit; a REPORT_REVIEW visit links to the consultation too.
ALTER TABLE "opd_visits" DROP CONSTRAINT "opd_visits_followup_link_chk";
ALTER TABLE "opd_visits" ADD CONSTRAINT "opd_visits_followup_link_chk" CHECK (
  "visit_type" IN ('FOLLOW_UP', 'REPORT_REVIEW') OR "previous_visit_id" IS NULL
);

-- 2. The shape of a review visit.
ALTER TABLE "opd_visits" ADD CONSTRAINT "opd_visits_report_review_chk" CHECK (
  "visit_type" <> 'REPORT_REVIEW'
  OR ("doctor_profile_id" IS NOT NULL AND "previous_visit_id" IS NOT NULL
      AND "token_no" IS NULL AND "token_date" IS NULL AND "queued_at" IS NOT NULL
      AND "status" <> 'AWAITING_PAYMENT')
);

-- 3. One review per earlier visit (a cancelled one does not count).
CREATE UNIQUE INDEX "opd_visits_report_review_once_key"
  ON "opd_visits"("tenant_id", "previous_visit_id")
  WHERE "visit_type" = 'REPORT_REVIEW' AND "status" <> 'CANCELLED';

-- 4. Insert rules. A visit starts AWAITING_PAYMENT, except a SCAN_ORDER visit (written COMPLETED) and a REPORT_REVIEW visit
--    (written WAITING). Based on the latest version of this function (batch 2, commit 3).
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

  IF NEW.visit_type = 'REPORT_REVIEW' THEN
    IF NEW.status <> 'WAITING' THEN
      RAISE EXCEPTION 'a report review visit is written waiting' USING ERRCODE = '23514';
    END IF;
    SELECT patient_id, status::text AS status, visit_type::text AS visit_type, doctor_profile_id, branch_id INTO v_prev
      FROM opd_visits WHERE tenant_id = NEW.tenant_id AND id = NEW.previous_visit_id;
    IF NOT FOUND
       OR v_prev.patient_id <> NEW.patient_id
       OR v_prev.status <> 'COMPLETED'
       OR v_prev.visit_type NOT IN ('NEW', 'FOLLOW_UP')
       OR v_prev.doctor_profile_id IS DISTINCT FROM NEW.doctor_profile_id
       OR v_prev.branch_id <> NEW.branch_id THEN
      RAISE EXCEPTION 'a report review follows a completed consultation of the same patient, doctor and branch'
        USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM radiology_studies s
       WHERE s.tenant_id = NEW.tenant_id AND s.visit_id = NEW.previous_visit_id AND s.status = 'REPORTED'
    ) THEN
      RAISE EXCEPTION 'a report review needs a reported scan of the earlier visit' USING ERRCODE = '23514';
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

-- 5. A review visit has no consultation bill: the existing rule (a consultation bill only for a visit awaiting payment)
--    already refuses it, since a review visit is never AWAITING_PAYMENT. Investigation bills for tests the doctor orders on a
--    review visit are the normal ones (the visit is in consultation or completed).
