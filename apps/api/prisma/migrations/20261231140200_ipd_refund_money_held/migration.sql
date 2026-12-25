-- Approvals step 3, from the review: at commit the money of a request still equals its refunds.
--
-- The check of 20261121090000 reads under row level security. A transaction that changed app.tenant_id just
-- before COMMIT found neither the request nor its refunds, and passed. Now a request that cannot be read refuses
-- the commit, for ordinary approvals as for one-person refunds, and the check of direct rows compares the money
-- itself. Nothing else changes; no new grant.

-- From 20261121090000 (search path as set by 20261231130000), plus the refusal when the request is not found.
CREATE OR REPLACE FUNCTION refund_request_matches_refunds()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_request_id text;
  q record;
  r record;
  v_status text;
BEGIN
  IF TG_TABLE_NAME = 'refund_requests' THEN
    v_request_id := NEW.id;
  ELSE
    v_request_id := NEW.request_id;
  END IF;
  SELECT status::text AS status, amount_paise, request_type::text AS request_type, visit_id INTO q
    FROM refund_requests WHERE tenant_id = NEW.tenant_id AND id = v_request_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the refund request cannot be read at commit' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) AS n, coalesce(sum(amount_paise::bigint), 0) AS total INTO r
    FROM refunds WHERE tenant_id = NEW.tenant_id AND request_id = v_request_id;
  IF q.status = 'APPROVED' THEN
    IF r.total <> q.amount_paise THEN
      RAISE EXCEPTION 'an approved request must equal the sum of its refunds' USING ERRCODE = '23514';
    END IF;
    IF q.request_type = 'CANCEL_VISIT' THEN
      SELECT status::text INTO v_status FROM opd_visits WHERE tenant_id = NEW.tenant_id AND id = q.visit_id;
      IF v_status IS DISTINCT FROM 'CANCELLED' THEN
        RAISE EXCEPTION 'an approved cancellation must leave the visit cancelled' USING ERRCODE = '23514';
      END IF;
    END IF;
  ELSIF r.n > 0 THEN
    RAISE EXCEPTION 'only an approved request can have refunds' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

-- From 20261231140000, plus the money.
CREATE OR REPLACE FUNCTION refund_requests_direct_decided()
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
  IF (
    SELECT coalesce(sum(amount_paise::bigint), 0) FROM refunds
     WHERE tenant_id = NEW.tenant_id AND request_id = NEW.id
  ) <> NEW.amount_paise THEN
    RAISE EXCEPTION 'a one-person refund must equal the sum of its refunds' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
