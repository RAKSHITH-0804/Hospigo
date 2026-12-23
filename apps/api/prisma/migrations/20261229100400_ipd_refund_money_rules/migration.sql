-- IPD Phase 4d: the refund rules learn about deposits. What a deposit can still return is the deposits of the
-- admission, less what was refunded, less what was applied to a bill. Every bill branch below is the function
-- as it was, word for word; the rules of who may decide are unchanged and cover deposit requests too.

-- What is left of the deposits of an admission. Only the refund rules call it (they run as the table owner).
CREATE FUNCTION ipd_deposit_left(p_tenant text, p_admission_id text)
RETURNS bigint
LANGUAGE sql
SET search_path = pg_catalog, public
AS $$
  SELECT coalesce((SELECT sum(amount_paise::bigint) FROM payments
                    WHERE tenant_id = p_tenant AND admission_id = p_admission_id), 0)
       - coalesce((SELECT sum(amount_paise::bigint) FROM refunds
                    WHERE tenant_id = p_tenant AND admission_id = p_admission_id), 0)
       - coalesce((SELECT sum(amount_paise::bigint) FROM ledger_entries
                    WHERE tenant_id = p_tenant AND admission_id = p_admission_id
                      AND entry_type = 'DEPOSIT_APPLIED'), 0)
$$;
REVOKE ALL ON FUNCTION ipd_deposit_left(text, text) FROM PUBLIC;

-- The admission twin of refund_request_assert, which stays as it is for bills.
CREATE FUNCTION refund_request_assert_admission(
  p_tenant text,
  p_admission_id text,
  p_amount integer,
  p_self_id text,
  p_check_pending boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_left bigint;
  v_pending bigint;
BEGIN
  PERFORM opd_assert_tenant(p_tenant);
  PERFORM 1 FROM ipd_admissions WHERE tenant_id = p_tenant AND id = p_admission_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'admission not found' USING ERRCODE = '23503';
  END IF;
  v_left := ipd_deposit_left(p_tenant, p_admission_id);
  IF p_amount > v_left THEN
    RAISE EXCEPTION 'the amount is more than what was paid and not yet refunded' USING ERRCODE = '23514';
  END IF;
  IF p_check_pending THEN
    SELECT coalesce(sum(amount_paise::bigint), 0) INTO v_pending
      FROM refund_requests
     WHERE tenant_id = p_tenant AND admission_id = p_admission_id AND status = 'REQUESTED'
       AND id IS DISTINCT FROM p_self_id;
    IF p_amount > v_left - v_pending THEN
      RAISE EXCEPTION 'other open requests already cover the refundable amount' USING ERRCODE = '23514';
    END IF;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION refund_request_assert_admission(text, text, integer, text, boolean) FROM PUBLIC;

CREATE OR REPLACE FUNCTION refund_requests_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  IF NEW.status <> 'REQUESTED' THEN
    RAISE EXCEPTION 'a request always starts as REQUESTED' USING ERRCODE = '23514';
  END IF;
  IF NEW.admission_id IS NOT NULL THEN
    PERFORM refund_request_assert_admission(NEW.tenant_id, NEW.admission_id, NEW.amount_paise, NEW.id, true);
  ELSE
    PERFORM refund_request_assert(
      NEW.tenant_id, NEW.bill_id, NEW.visit_id, NEW.request_type, NEW.amount_paise, NEW.id, true
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION refund_requests_guard_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  IF (NEW.id, NEW.tenant_id, NEW.branch_id, NEW.bill_id, NEW.visit_id, NEW.admission_id, NEW.request_type,
      NEW.amount_paise, NEW.reason, NEW.requested_by, NEW.requested_at, NEW.idempotency_key)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.branch_id, OLD.bill_id, OLD.visit_id, OLD.admission_id, OLD.request_type,
      OLD.amount_paise, OLD.reason, OLD.requested_by, OLD.requested_at, OLD.idempotency_key) THEN
    RAISE EXCEPTION 'a refund request cannot be edited' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> 'REQUESTED' THEN
    RAISE EXCEPTION 'a decided request cannot change' USING ERRCODE = '23514';
  END IF;
  IF NEW.status NOT IN ('APPROVED', 'REJECTED') THEN
    RAISE EXCEPTION 'a request can only be approved or rejected' USING ERRCODE = '23514';
  END IF;
  IF NEW.decided_by IS NOT DISTINCT FROM OLD.requested_by THEN
    RAISE EXCEPTION 'the person who asked cannot decide the request' USING ERRCODE = '23514';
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

CREATE OR REPLACE FUNCTION refunds_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  a record;
  b record;
  q record;
  p record;
  m record;
  v_started timestamptz;
  v_done bigint;
  v_applied bigint;
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  IF NEW.admission_id IS NOT NULL THEN
    -- Same lock order as the request rules: the admission first. A refund is allowed after discharge.
    SELECT branch_id INTO a
      FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id FOR NO KEY UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'admission not found' USING ERRCODE = '23503';
    END IF;
    IF NEW.branch_id <> a.branch_id THEN
      RAISE EXCEPTION 'refund branch must be the admission branch' USING ERRCODE = '23514';
    END IF;
    -- the same moment as its ledger row (see the payment rules)
    NEW.refunded_at := now();
  ELSE
    -- Same lock order as the request rules: the bill first.
    SELECT branch_id, visit_id, bill_type::text AS bill_type, paid_paise, refunded_paise INTO b
      FROM bills WHERE tenant_id = NEW.tenant_id AND id = NEW.bill_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'bill not found' USING ERRCODE = '23503';
    END IF;
    IF NEW.branch_id <> b.branch_id THEN
      RAISE EXCEPTION 'refund branch must be the bill branch' USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT status::text AS status, decided_by, admission_id INTO q
    FROM refund_requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id;
  IF NOT FOUND OR q.status <> 'APPROVED' OR q.admission_id IS DISTINCT FROM NEW.admission_id THEN
    RAISE EXCEPTION 'money is returned only for an approved request' USING ERRCODE = '23514';
  END IF;
  IF NEW.refunded_by IS DISTINCT FROM q.decided_by THEN
    RAISE EXCEPTION 'the refund is recorded by the person who approved it' USING ERRCODE = '23514';
  END IF;

  SELECT amount_paise, payment_mode_id, admission_id INTO p
    FROM payments WHERE tenant_id = NEW.tenant_id AND id = NEW.payment_id;
  IF NOT FOUND OR p.payment_mode_id <> NEW.payment_mode_id OR p.admission_id IS DISTINCT FROM NEW.admission_id THEN
    RAISE EXCEPTION 'a refund follows the original payment mode' USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(sum(amount_paise::bigint), 0) INTO v_done
    FROM refunds WHERE tenant_id = NEW.tenant_id AND payment_id = NEW.payment_id;
  SELECT coalesce(sum(amount_paise::bigint), 0) INTO v_applied
    FROM ledger_entries
   WHERE tenant_id = NEW.tenant_id AND payment_id = NEW.payment_id AND entry_type = 'DEPOSIT_APPLIED';
  IF NEW.amount_paise > p.amount_paise - v_done - v_applied THEN
    RAISE EXCEPTION 'a refund is more than that payment can still return' USING ERRCODE = '23514';
  END IF;

  IF NEW.admission_id IS NOT NULL THEN
    IF NEW.amount_paise > ipd_deposit_left(NEW.tenant_id, NEW.admission_id) THEN
      RAISE EXCEPTION 'a refund is more than the deposits have left to return' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.amount_paise > b.paid_paise - b.refunded_paise THEN
      RAISE EXCEPTION 'a refund is more than the bill has left to return' USING ERRCODE = '23514';
    END IF;

    IF b.bill_type = 'CONSULTATION' THEN
      SELECT consultation_started_at INTO v_started
        FROM opd_visits WHERE tenant_id = NEW.tenant_id AND id = b.visit_id;
      IF v_started IS NOT NULL THEN
        RAISE EXCEPTION 'the consultation has started: the consultation bill cannot be refunded'
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  SELECT requires_reference INTO m
    FROM payment_modes WHERE tenant_id = NEW.tenant_id AND id = NEW.payment_mode_id;
  IF m.requires_reference AND length(btrim(coalesce(NEW.reference_no, ''))) = 0 THEN
    RAISE EXCEPTION 'a reference number is required for this payment mode' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION refunds_after_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  -- The ledger trigger then recalculates refunded_paise of the bill (the bill itself is not edited).
  INSERT INTO ledger_entries (id, tenant_id, bill_id, admission_id, branch_id, entry_type, amount_paise)
  VALUES (gen_random_uuid()::text, NEW.tenant_id, NEW.bill_id, NEW.admission_id, NEW.branch_id, 'REFUND',
          NEW.amount_paise);
  RETURN NEW;
END;
$$;
