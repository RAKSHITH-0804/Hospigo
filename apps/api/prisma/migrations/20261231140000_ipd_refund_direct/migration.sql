-- Approvals step 3 (docs/ipd/approvals-plan.md): an Admin may refund a deposit alone, in one step.
--
-- The row is marked `direct` when it is made and can never change. Ordinary requests keep the two-person rule
-- exactly as it was: the person who asked cannot decide. A direct row is the opposite case and nothing else:
-- decided by the person who made it, only ever APPROVED, only for an admission (never an OPD bill), never left
-- waiting, and only when that person holds a ready-made Super Admin or Admin role with ipd.refunds.approve
-- for this branch. A custom role that was given the same permission is not enough.
--
-- The database does not know who is signed in: it checks the user id the application writes, as the two-person
-- rule does. It guards against a bug in the application, not against someone who holds its database login.
--
-- The check is written inside the two guard functions: a helper function would need an EXECUTE grant. No new
-- grant, role or policy: the application's INSERT right on the table covers the new column, and its UPDATE
-- right stays limited to the decision columns, so it cannot change `direct`.

ALTER TABLE "refund_requests" ADD COLUMN "direct" BOOLEAN NOT NULL DEFAULT false;

-- Someone else decides an ordinary request; the maker decides a direct one.
ALTER TABLE "refund_requests"
  DROP CONSTRAINT "refund_requests_decider_chk",
  ADD CONSTRAINT "refund_requests_decider_chk" CHECK (
    "decided_by" IS NULL
    OR (NOT "direct" AND "decided_by" <> "requested_by")
    OR ("direct" AND "decided_by" = "requested_by")
  );
-- OPD bills never; and a direct refund is never declined.
ALTER TABLE "refund_requests" ADD CONSTRAINT "refund_requests_direct_chk" CHECK (
  NOT "direct" OR ("admission_id" IS NOT NULL AND "status" <> 'REJECTED')
);

-- From 20261229100400 (search path as set by 20261231130000), plus the direct rules.
CREATE OR REPLACE FUNCTION refund_requests_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  IF NEW.status <> 'REQUESTED' THEN
    RAISE EXCEPTION 'a request always starts as REQUESTED' USING ERRCODE = '23514';
  END IF;
  IF NEW.direct THEN
    IF NEW.admission_id IS NULL THEN
      RAISE EXCEPTION 'only a deposit can be refunded by one person' USING ERRCODE = '23514';
    END IF;
    -- what is counted after the admission lock must not come from an older snapshot
    IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
      RAISE EXCEPTION 'a one-person refund is written only in a read committed transaction' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.admission_id IS NOT NULL THEN
    PERFORM refund_request_assert_admission(NEW.tenant_id, NEW.admission_id, NEW.amount_paise, NEW.id, true);
  ELSE
    PERFORM refund_request_assert(
      NEW.tenant_id, NEW.bill_id, NEW.visit_id, NEW.request_type, NEW.amount_paise, NEW.id, true
    );
  END IF;
  -- may this person refund alone? The same rule as the application's (ipd-refund-alone.ts).
  IF NEW.direct AND NOT EXISTS (
    SELECT 1
      FROM users u
      JOIN hospitals h ON h.id = u.tenant_id AND h.is_active AND h.status = 'ACTIVE'
      JOIN branches b ON b.tenant_id = u.tenant_id AND b.id = NEW.branch_id AND b.is_active
      JOIN role_assignments ra ON ra.tenant_id = u.tenant_id AND ra.user_id = u.id AND ra.is_active
      JOIN roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id AND r.is_active AND r.is_system
        AND r.code IN ('SUPER_ADMIN', 'BRANCH_ADMIN')
      JOIN role_permissions rp ON rp.tenant_id = r.tenant_id AND rp.role_id = r.id AND rp.is_active
      JOIN permissions p ON p.id = rp.permission_id AND p.is_active AND p.code = 'ipd.refunds.approve'
     WHERE u.tenant_id = NEW.tenant_id AND u.id = NEW.requested_by AND u.is_active
       AND (ra.scope_type = 'HOSPITAL' OR EXISTS (
         SELECT 1 FROM role_assignment_branches rab
           JOIN user_branches ub ON ub.tenant_id = rab.tenant_id AND ub.branch_id = rab.branch_id
             AND ub.user_id = u.id AND ub.is_active
          WHERE rab.tenant_id = ra.tenant_id AND rab.assignment_id = ra.id
            AND rab.branch_id = NEW.branch_id AND rab.is_active))
  ) THEN
    RAISE EXCEPTION 'only an Admin of this branch may refund alone' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- From 20261229100400, plus: `direct` never changes, and who decides depends on it.
CREATE OR REPLACE FUNCTION refund_requests_guard_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  IF (NEW.id, NEW.tenant_id, NEW.branch_id, NEW.bill_id, NEW.visit_id, NEW.admission_id, NEW.request_type,
      NEW.amount_paise, NEW.reason, NEW.requested_by, NEW.requested_at, NEW.idempotency_key, NEW.direct)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.branch_id, OLD.bill_id, OLD.visit_id, OLD.admission_id, OLD.request_type,
      OLD.amount_paise, OLD.reason, OLD.requested_by, OLD.requested_at, OLD.idempotency_key, OLD.direct) THEN
    RAISE EXCEPTION 'a refund request cannot be edited' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'REQUESTED' THEN
    RAISE EXCEPTION 'a decided request cannot change' USING ERRCODE = '23514';
  END IF;
  IF NEW.status NOT IN ('APPROVED', 'REJECTED') THEN
    RAISE EXCEPTION 'a request can only be approved or rejected' USING ERRCODE = '23514';
  END IF;
  IF NOT OLD.direct AND NEW.decided_by IS NOT DISTINCT FROM OLD.requested_by THEN
    RAISE EXCEPTION 'the person who asked cannot decide the request' USING ERRCODE = '23514';
  END IF;
  IF OLD.direct THEN
    IF NEW.status <> 'APPROVED' OR NEW.decided_by IS DISTINCT FROM OLD.requested_by THEN
      RAISE EXCEPTION 'a one-person refund is approved by the person who made it' USING ERRCODE = '23514';
    END IF;
    IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
      RAISE EXCEPTION 'a one-person refund is written only in a read committed transaction' USING ERRCODE = '23514';
    END IF;
    -- asked again at the moment of deciding: the same rule as at insert
    IF NOT EXISTS (
      SELECT 1
        FROM users u
        JOIN hospitals h ON h.id = u.tenant_id AND h.is_active AND h.status = 'ACTIVE'
        JOIN branches b ON b.tenant_id = u.tenant_id AND b.id = NEW.branch_id AND b.is_active
        JOIN role_assignments ra ON ra.tenant_id = u.tenant_id AND ra.user_id = u.id AND ra.is_active
        JOIN roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id AND r.is_active AND r.is_system
          AND r.code IN ('SUPER_ADMIN', 'BRANCH_ADMIN')
        JOIN role_permissions rp ON rp.tenant_id = r.tenant_id AND rp.role_id = r.id AND rp.is_active
        JOIN permissions p ON p.id = rp.permission_id AND p.is_active AND p.code = 'ipd.refunds.approve'
       WHERE u.tenant_id = NEW.tenant_id AND u.id = NEW.decided_by AND u.is_active
         AND (ra.scope_type = 'HOSPITAL' OR EXISTS (
           SELECT 1 FROM role_assignment_branches rab
             JOIN user_branches ub ON ub.tenant_id = rab.tenant_id AND ub.branch_id = rab.branch_id
               AND ub.user_id = u.id AND ub.is_active
            WHERE rab.tenant_id = ra.tenant_id AND rab.assignment_id = ra.id
              AND rab.branch_id = NEW.branch_id AND rab.is_active))
    ) THEN
      RAISE EXCEPTION 'only an Admin of this branch may refund alone' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW.status = 'APPROVED' THEN
    -- The rules are checked again at the moment of approval (the visit may have moved on).
    IF NEW.admission_id IS NOT NULL THEN
      PERFORM refund_request_assert_admission(NEW.tenant_id, NEW.admission_id, NEW.amount_paise, NEW.id, false);
    ELSE
      PERFORM refund_request_assert(
        NEW.tenant_id, NEW.bill_id, NEW.visit_id, NEW.request_type, NEW.amount_paise, NEW.id, false
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- At commit: a direct row is approved (its money then equals its refunds, by refund_requests_match_refunds).
-- Fails closed: a row that cannot be seen as approved refuses the commit.
CREATE FUNCTION refund_requests_direct_decided()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM refund_requests
     WHERE tenant_id = NEW.tenant_id AND id = NEW.id AND status = 'APPROVED'
  ) THEN
    RAISE EXCEPTION 'a one-person refund is never left waiting' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION refund_requests_direct_decided() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER refund_requests_direct_decided AFTER INSERT ON refund_requests
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.direct)
  EXECUTE FUNCTION refund_requests_direct_decided();
