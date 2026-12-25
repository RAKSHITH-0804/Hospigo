-- Approvals step 2 (docs/ipd/approvals-plan.md, section (a)): who may admit but not cancel asks to have an
-- admission cancelled, and who may cancel decides.
--
-- The application login may add a request and write its decision, nothing else: UPDATE is granted on the status
-- and decision columns only, and there is no DELETE. HQ and the patient login get nothing. The database itself
-- holds: asking locks the admission and is refused once it is cancelled or discharged; one waiting request for
-- an admission; the requester never approves or declines; a decided row never changes; at COMMIT, APPROVED
-- needs a cancelled admission and CLOSED a cancelled or discharged one. Nothing here needs a right to run a
-- function (the two guards run with the caller's own rights, the rest are triggers).

CREATE TYPE "IpdCancelRequestStatus" AS ENUM ('REQUESTED', 'APPROVED', 'DECLINED', 'CLOSED');

CREATE TABLE "ipd_cancel_requests" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "admission_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "IpdCancelRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "requested_by" TEXT NOT NULL,
    "requested_at" TIMESTAMPTZ(3) NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "decided_by" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" TEXT,
    CONSTRAINT "ipd_cancel_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ipd_cancel_requests_text_chk" CHECK (
      length(btrim("reason")) > 0 AND length("reason") <= 160
      AND length(btrim("idempotency_key")) > 0
      AND ("decision_note" IS NULL OR (length(btrim("decision_note")) > 0 AND length("decision_note") <= 160))
    ),
    CONSTRAINT "ipd_cancel_requests_decision_chk" CHECK (
      ("status" = 'REQUESTED') = ("decided_by" IS NULL)
      AND ("decided_by" IS NULL) = ("decided_at" IS NULL)
      AND ("status" <> 'REQUESTED' OR "decision_note" IS NULL)
      AND ("status" <> 'DECLINED' OR "decision_note" IS NOT NULL)
    ),
    -- CLOSED is exempt: an Admin who had asked must still be able to cancel
    CONSTRAINT "ipd_cancel_requests_decider_chk" CHECK (
      "status" NOT IN ('APPROVED', 'DECLINED') OR "decided_by" <> "requested_by"
    )
);
CREATE UNIQUE INDEX "ipd_cancel_requests_tenant_id_id_key" ON "ipd_cancel_requests"("tenant_id", "id");
CREATE UNIQUE INDEX "ipd_cancel_requests_idempotency_key"
  ON "ipd_cancel_requests"("tenant_id", "idempotency_key");
CREATE UNIQUE INDEX "ipd_cancel_requests_one_waiting_key"
  ON "ipd_cancel_requests"("tenant_id", "admission_id") WHERE "status" = 'REQUESTED';
CREATE INDEX "ipd_cancel_requests_list_idx"
  ON "ipd_cancel_requests"("tenant_id", "branch_id", "status", "requested_at");
CREATE INDEX "ipd_cancel_requests_admission_idx"
  ON "ipd_cancel_requests"("tenant_id", "admission_id", "requested_at");

ALTER TABLE "ipd_cancel_requests" ADD CONSTRAINT "ipd_cancel_requests_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "hospitals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_cancel_requests" ADD CONSTRAINT "ipd_cancel_requests_branch_fkey"
  FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_cancel_requests" ADD CONSTRAINT "ipd_cancel_requests_admission_fkey"
  FOREIGN KEY ("tenant_id", "admission_id", "branch_id") REFERENCES "ipd_admissions"("tenant_id", "id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_cancel_requests" ADD CONSTRAINT "ipd_cancel_requests_requested_by_fkey"
  FOREIGN KEY ("tenant_id", "requested_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ipd_cancel_requests" ADD CONSTRAINT "ipd_cancel_requests_decided_by_fkey"
  FOREIGN KEY ("tenant_id", "decided_by") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ipd_cancel_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ipd_cancel_requests" FORCE ROW LEVEL SECURITY;
CREATE POLICY ipd_cancel_requests_app_all ON ipd_cancel_requests
  FOR ALL TO hospigo_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON TABLE ipd_cancel_requests TO hospigo_app;
GRANT UPDATE (status, decided_by, decided_at, decision_note) ON TABLE ipd_cancel_requests TO hospigo_app;
GRANT ALL ON TABLE ipd_cancel_requests TO hospigo_owner;

-- A request starts waiting, on an admission that has not ended. The lock is the one a cancel takes, so of an
-- ask and a cancel at once the second sees what the first did.
CREATE FUNCTION ipd_cancel_requests_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_status text;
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
  RETURN NEW;
END;
$$;
CREATE TRIGGER ipd_cancel_requests_guard_insert BEFORE INSERT ON ipd_cancel_requests
  FOR EACH ROW EXECUTE FUNCTION ipd_cancel_requests_guard_insert();

-- A decided row never changes, and what was asked never changes, for the owner login too.
CREATE FUNCTION ipd_cancel_requests_guard_update()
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
      NEW.requested_at, NEW.idempotency_key)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.branch_id, OLD.admission_id, OLD.reason, OLD.requested_by,
      OLD.requested_at, OLD.idempotency_key) THEN
    RAISE EXCEPTION 'what was asked is never changed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ipd_cancel_requests_guard_update BEFORE UPDATE ON ipd_cancel_requests
  FOR EACH ROW EXECUTE FUNCTION ipd_cancel_requests_guard_update();

-- At COMMIT: APPROVED means the admission is cancelled; CLOSED that it is cancelled or discharged. A
-- transaction that can no longer read the admission (app.tenant_id changed) is refused.
CREATE FUNCTION ipd_cancel_requests_decided()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status::text INTO v_status
    FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the admission of the cancel request cannot be read at commit' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'APPROVED' AND v_status <> 'CANCELLED' THEN
    RAISE EXCEPTION 'an approved cancel request must leave the admission cancelled' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'CLOSED' AND v_status NOT IN ('CANCELLED', 'DISCHARGED') THEN
    RAISE EXCEPTION 'a request is closed only for a cancelled or discharged admission' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER ipd_cancel_requests_decided
  AFTER UPDATE ON ipd_cancel_requests
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.status IN ('APPROVED', 'CLOSED'))
  EXECUTE FUNCTION ipd_cancel_requests_decided();

-- nothing is deleted, for the owner login as well
CREATE TRIGGER ipd_cancel_requests_refuse_delete
  BEFORE DELETE ON ipd_cancel_requests
  FOR EACH ROW EXECUTE FUNCTION refuse_opd_price_mutation();
CREATE TRIGGER ipd_cancel_requests_refuse_truncate
  BEFORE TRUNCATE ON ipd_cancel_requests
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_opd_price_truncate();
