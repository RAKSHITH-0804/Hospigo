-- IPD Phase 4d: the rules of the money tables learn about deposits (a row with admission_id and no bill_id).
-- Every bill branch below is the function as it was, word for word. SECURITY DEFINER and the search path are
-- written again on each function: CREATE OR REPLACE would otherwise drop them.
--
-- The admission is the lock of its deposit money, as the bill is for bill money (FOR NO KEY UPDATE: it
-- conflicts with the application's own lock on the row, not with the key locks other child rows take).
--
-- The time of a deposit is stamped here (the start of its transaction, the same as its ledger row), whatever
-- the application sent: Prisma fills a now() default itself, and a payment and its ledger row must be on the
-- same day. Bill money is left as it was.

-- A receipt: of a bill, or of an admission of the same branch that is not over.
CREATE OR REPLACE FUNCTION receipts_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  a record;
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  IF NEW.admission_id IS NOT NULL THEN
    SELECT branch_id, status::text AS status INTO a
      FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id FOR NO KEY UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'admission not found' USING ERRCODE = '23503';
    END IF;
    IF NEW.branch_id <> a.branch_id THEN
      RAISE EXCEPTION 'receipt branch must be the admission branch' USING ERRCODE = '23514';
    END IF;
    IF a.status IN ('CANCELLED', 'DISCHARGED') THEN
      RAISE EXCEPTION 'the admission is over' USING ERRCODE = '23514';
    END IF;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  PERFORM 1 FROM bills WHERE tenant_id = NEW.tenant_id AND id = NEW.bill_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'bill not found' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;

-- A payment: the same owner rules, then the same payment mode and reference rules for both. A deposit has no
-- amount due, so nothing caps it here beyond the positive amount.
CREATE OR REPLACE FUNCTION payments_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  a record;
  b record;
  m record;
  v_visit_status visit_status;
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);

  IF NEW.admission_id IS NOT NULL THEN
    SELECT branch_id, status::text AS status INTO a
      FROM ipd_admissions WHERE tenant_id = NEW.tenant_id AND id = NEW.admission_id FOR NO KEY UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'admission not found' USING ERRCODE = '23503';
    END IF;
    IF NEW.branch_id <> a.branch_id THEN
      RAISE EXCEPTION 'payment branch must be the admission branch' USING ERRCODE = '23514';
    END IF;
    IF a.status IN ('CANCELLED', 'DISCHARGED') THEN
      RAISE EXCEPTION 'the admission is over' USING ERRCODE = '23514';
    END IF;
    NEW.paid_at := now();
    NEW.created_at := now();
  ELSE
    -- The row lock serialises parallel payments on one bill: the second one sees the first's total.
    SELECT total_paise, paid_paise, branch_id, visit_id INTO b
      FROM bills WHERE tenant_id = NEW.tenant_id AND id = NEW.bill_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'bill not found' USING ERRCODE = '23503';
    END IF;
    IF NEW.branch_id <> b.branch_id THEN
      RAISE EXCEPTION 'payment branch must be the bill branch' USING ERRCODE = '23514';
    END IF;

    SELECT status INTO v_visit_status FROM opd_visits WHERE tenant_id = NEW.tenant_id AND id = b.visit_id;
    IF v_visit_status = 'CANCELLED' THEN
      RAISE EXCEPTION 'the visit is cancelled' USING ERRCODE = '23514';
    END IF;

    IF NEW.amount_paise > b.total_paise - b.paid_paise THEN
      RAISE EXCEPTION 'payment exceeds the amount due' USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT requires_reference, active INTO m
    FROM payment_modes WHERE tenant_id = NEW.tenant_id AND id = NEW.payment_mode_id;
  IF NOT FOUND OR NOT m.active THEN
    RAISE EXCEPTION 'payment mode is not available' USING ERRCODE = '23514';
  END IF;
  IF m.requires_reference AND length(btrim(coalesce(NEW.reference_no, ''))) = 0 THEN
    RAISE EXCEPTION 'a reference number is required for this payment mode' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION payments_after_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  INSERT INTO ledger_entries (id, tenant_id, bill_id, admission_id, branch_id, entry_type, amount_paise, payment_id)
  VALUES (gen_random_uuid()::text, NEW.tenant_id, NEW.bill_id, NEW.admission_id, NEW.branch_id, 'PAYMENT',
          NEW.amount_paise, NEW.id);
  RETURN NEW;
END;
$$;

-- A deposit row has no bill to recalculate. A deposit applied to a bill counts as paid on that bill, so the
-- amount cannot be collected a second time.
CREATE OR REPLACE FUNCTION ledger_entries_after_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  IF NEW.bill_id IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM bills WHERE tenant_id = NEW.tenant_id AND id = NEW.bill_id FOR UPDATE;
  PERFORM set_config('hospigo.ledger_update', 'on', true);
  UPDATE bills b
     SET paid_paise = s.paid,
         refunded_paise = s.refunded,
         payment_status = CASE
           WHEN b.total_paise = 0 THEN 'PAID'
           WHEN s.paid = 0 THEN 'UNPAID'
           WHEN s.paid >= b.total_paise THEN 'PAID'
           ELSE 'PART_PAID'
         END::payment_status
    FROM (
      SELECT coalesce(sum(amount_paise) FILTER (WHERE entry_type IN ('PAYMENT', 'DEPOSIT_APPLIED')), 0) AS paid,
             coalesce(sum(amount_paise) FILTER (WHERE entry_type = 'REFUND'), 0) AS refunded
        FROM ledger_entries
       WHERE tenant_id = NEW.tenant_id AND bill_id = NEW.bill_id
    ) s
   WHERE b.tenant_id = NEW.tenant_id AND b.id = NEW.bill_id;
  PERFORM set_config('hospigo.ledger_update', 'off', true);
  RETURN NEW;
END;
$$;
