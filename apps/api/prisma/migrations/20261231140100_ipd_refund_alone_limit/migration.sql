-- Approvals step 4 (docs/ipd/approvals-plan.md): the most an Admin may refund alone, one amount for each branch.
--
-- Empty (the default): no limit. 0: never alone. The Super Admin is not limited. All one-person refunds of one
-- admission are added up. The application checks first; the database holds it when the direct row is inserted.
-- Who may set the amount is checked by the application only.
--
-- No new grant: the application's rights on ipd_settings are for the whole table.

ALTER TABLE "ipd_settings" ADD COLUMN "admin_refund_alone_limit_paise" INTEGER;
ALTER TABLE "ipd_settings" ADD CONSTRAINT "ipd_settings_refund_alone_limit_chk" CHECK (
  "admin_refund_alone_limit_paise" IS NULL OR "admin_refund_alone_limit_paise" BETWEEN 0 AND 1000000000
);

-- From 20261231140000, plus the limit.
CREATE OR REPLACE FUNCTION refund_requests_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_limit integer;
  v_alone bigint;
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
  -- The branch's limit, for everyone but the Super Admin. Counted over every one-person refund of the
  -- admission, so it cannot be split; the admission is locked above, so two at once are counted in turn.
  IF NEW.direct AND NOT EXISTS (
    SELECT 1
      FROM role_assignments ra
      JOIN roles r ON r.tenant_id = ra.tenant_id AND r.id = ra.role_id
     WHERE ra.tenant_id = NEW.tenant_id AND ra.user_id = NEW.requested_by AND ra.is_active
       AND ra.scope_type = 'HOSPITAL' AND r.code = 'SUPER_ADMIN'
  ) THEN
    SELECT admin_refund_alone_limit_paise INTO v_limit
      FROM ipd_settings WHERE tenant_id = NEW.tenant_id AND branch_id = NEW.branch_id;
    IF v_limit IS NOT NULL THEN
      SELECT coalesce(sum(amount_paise::bigint), 0) INTO v_alone
        FROM refund_requests
       WHERE tenant_id = NEW.tenant_id AND admission_id = NEW.admission_id AND direct
         AND id IS DISTINCT FROM NEW.id;
      IF v_alone + NEW.amount_paise > v_limit THEN
        RAISE EXCEPTION 'that is above the amount that may be refunded alone' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
