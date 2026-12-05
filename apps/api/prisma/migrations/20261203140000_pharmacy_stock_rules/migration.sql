-- Pharmacy P1-3, part 2: the rules of the stock tables.
-- One concern: triggers and helper functions that make the stock tables trustworthy, plus the reconcile view.
--
--   * pharmacy_stock_movements is the truth. A SECURITY DEFINER trigger locks the batch row, checks the rules and
--     applies the quantity change to the CACHE (pharmacy_stock_batches.quantity_on_hand). A negative result is
--     refused (the CHECK is the last guard).
--   * The cache cannot be edited by hand: a change of quantity_on_hand is accepted only while the movement trigger
--     is running (flag AND trigger depth), so a session that merely sets the flag is still refused. Owner too.
--   * Receipts, lines, movements and batches are never updated, deleted or truncated.
--   * A deferred check proves at commit that a receipt has lines, that its total is the sum of its lines, and that
--     every line matches its batch and its PURCHASE movement.
--   * Rules in the database: expired stock cannot be issued (SALE, TRANSFER_OUT); new stock (PURCHASE,
--     TRANSFER_IN) cannot be added for a deactivated medicine or one switched off for the branch; the pack
--     structure of a medicine that has stock cannot change.
--   * pharmacy_stock_reconcile compares every batch with the sum of its movements (security_invoker: row level
--     security of the CALLER applies, so a hospital sees only its own rows).

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------

CREATE FUNCTION pharmacy_assert_tenant(p_tenant text)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_session text := nullif(current_setting('app.tenant_id', true), '');
BEGIN
  IF session_user = 'hospigo_app' THEN
    IF v_session IS NULL OR p_tenant IS DISTINCT FROM v_session THEN
      RAISE EXCEPTION 'tenant mismatch' USING ERRCODE = '42501';
    END IF;
  ELSIF v_session IS NOT NULL AND p_tenant IS DISTINCT FROM v_session THEN
    RAISE EXCEPTION 'tenant mismatch' USING ERRCODE = '42501';
  END IF;
END;
$$;

-- The hospital's time zone: opd_settings.timezone, or Asia/Kolkata when the hospital has no OPD settings row
-- (Pharmacy works with OPD switched off).
CREATE FUNCTION pharmacy_zone(p_tenant text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT coalesce((SELECT timezone FROM opd_settings WHERE tenant_id = p_tenant), 'Asia/Kolkata')
$$;

-- Expiry convention: a pack is sellable THROUGH its expiry date (a pack marked 12/2027 is stored as 2027-12-31)
-- and expired from the next day, in the hospital's day.
CREATE FUNCTION pharmacy_is_expired(p_expiry date, p_at timestamptz, p_zone text)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$ SELECT (p_at AT TIME ZONE p_zone)::date > p_expiry $$;

GRANT EXECUTE ON FUNCTION pharmacy_assert_tenant(text) TO hospigo_app, hospigo_owner;
GRANT EXECUTE ON FUNCTION pharmacy_is_expired(date, timestamptz, text) TO hospigo_app, hospigo_owner;
GRANT EXECUTE ON FUNCTION pharmacy_zone(text) TO hospigo_owner;

CREATE FUNCTION pharmacy_refuse_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: a correction is a new entry', TG_TABLE_NAME USING ERRCODE = '23514';
END;
$$;

CREATE FUNCTION pharmacy_refuse_truncate()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% cannot be truncated', TG_TABLE_NAME USING ERRCODE = '23514';
END;
$$;

-- ---------------------------------------------------------------------------------------------
-- Batches: born empty, identity never changes, quantity changes only through a movement
-- ---------------------------------------------------------------------------------------------

CREATE FUNCTION pharmacy_stock_batches_before_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM pharmacy_assert_tenant(NEW.tenant_id);
  IF NEW.quantity_on_hand <> 0 THEN
    RAISE EXCEPTION 'a stock batch starts empty: stock arrives through a stock movement' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION pharmacy_stock_batches_before_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (NEW.id, NEW.tenant_id, NEW.branch_id, NEW.medicine_id, NEW.batch_number, NEW.expiry_date,
      NEW.units_per_pack, NEW.packs_per_box, NEW.cost_per_pack_paise, NEW.mrp_per_pack_paise, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.branch_id, OLD.medicine_id, OLD.batch_number, OLD.expiry_date,
      OLD.units_per_pack, OLD.packs_per_box, OLD.cost_per_pack_paise, OLD.mrp_per_pack_paise, OLD.created_at) THEN
    RAISE EXCEPTION 'a stock batch cannot be changed' USING ERRCODE = '23514';
  END IF;
  -- accepted only from inside the movement trigger (trigger depth 2), never from a plain statement
  IF NEW.quantity_on_hand IS DISTINCT FROM OLD.quantity_on_hand
     AND (coalesce(current_setting('hospigo.stock_update', true), '') <> 'on' OR pg_trigger_depth() < 2) THEN
    RAISE EXCEPTION 'quantity on hand is maintained by stock movements only' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER pharmacy_stock_batches_bi BEFORE INSERT ON pharmacy_stock_batches
  FOR EACH ROW EXECUTE FUNCTION pharmacy_stock_batches_before_insert();
CREATE TRIGGER pharmacy_stock_batches_bu BEFORE UPDATE ON pharmacy_stock_batches
  FOR EACH ROW EXECUTE FUNCTION pharmacy_stock_batches_before_update();

-- ---------------------------------------------------------------------------------------------
-- The movement trigger: lock the batch, apply the rules, apply the change to the cache
-- ---------------------------------------------------------------------------------------------

CREATE FUNCTION pharmacy_stock_movements_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  b pharmacy_stock_batches%ROWTYPE;
  v_after integer;
  v_active boolean;
BEGIN
  PERFORM pharmacy_assert_tenant(NEW.tenant_id);

  SELECT * INTO b FROM pharmacy_stock_batches
   WHERE tenant_id = NEW.tenant_id AND id = NEW.batch_id
   FOR UPDATE;
  IF NOT FOUND OR b.branch_id <> NEW.branch_id OR b.medicine_id <> NEW.medicine_id THEN
    RAISE EXCEPTION 'a stock movement must match its batch, branch and medicine' USING ERRCODE = '23514';
  END IF;
  IF NEW.units_per_pack <> b.units_per_pack THEN
    RAISE EXCEPTION 'a stock movement must carry the pack structure of its batch' USING ERRCODE = '23514';
  END IF;

  -- expired stock cannot be issued (the engine checks first; this is the backstop)
  IF NEW.movement_type IN ('SALE', 'TRANSFER_OUT')
     AND pharmacy_is_expired(b.expiry_date, now(), pharmacy_zone(NEW.tenant_id)) THEN
    RAISE EXCEPTION 'expired stock cannot be issued' USING ERRCODE = '23514';
  END IF;

  -- new stock cannot be added for a deactivated medicine or one switched off for this branch
  IF NEW.movement_type IN ('PURCHASE', 'TRANSFER_IN') THEN
    SELECT active INTO v_active FROM medicines WHERE tenant_id = NEW.tenant_id AND id = NEW.medicine_id;
    IF v_active IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'stock cannot be added for a deactivated medicine' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM pharmacy_branch_medicines
                WHERE tenant_id = NEW.tenant_id AND branch_id = NEW.branch_id
                  AND medicine_id = NEW.medicine_id AND enabled = false) THEN
      RAISE EXCEPTION 'the medicine is switched off for this branch' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF b.quantity_on_hand + NEW.quantity_delta < 0 THEN
    RAISE EXCEPTION 'not enough stock in the batch' USING ERRCODE = '23514';
  END IF;

  BEGIN
    PERFORM set_config('hospigo.stock_update', 'on', true);
    UPDATE pharmacy_stock_batches
       SET quantity_on_hand = quantity_on_hand + NEW.quantity_delta
     WHERE tenant_id = NEW.tenant_id AND id = NEW.batch_id
    RETURNING quantity_on_hand INTO v_after;
    PERFORM set_config('hospigo.stock_update', 'off', true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('hospigo.stock_update', 'off', true);
    RAISE;
  END;

  NEW.quantity_after := v_after;
  RETURN NEW;
END;
$$;

CREATE TRIGGER pharmacy_stock_movements_bi BEFORE INSERT ON pharmacy_stock_movements
  FOR EACH ROW EXECUTE FUNCTION pharmacy_stock_movements_before_insert();

-- ---------------------------------------------------------------------------------------------
-- Receipts and lines: tenant check on insert, deferred proof of consistency
-- ---------------------------------------------------------------------------------------------

CREATE FUNCTION pharmacy_receipt_rows_before_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM pharmacy_assert_tenant(NEW.tenant_id);
  RETURN NEW;
END;
$$;

CREATE TRIGGER pharmacy_goods_receipts_bi BEFORE INSERT ON pharmacy_goods_receipts
  FOR EACH ROW EXECUTE FUNCTION pharmacy_receipt_rows_before_insert();
CREATE TRIGGER pharmacy_goods_receipt_lines_bi BEFORE INSERT ON pharmacy_goods_receipt_lines
  FOR EACH ROW EXECUTE FUNCTION pharmacy_receipt_rows_before_insert();

CREATE FUNCTION pharmacy_receipt_check()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_receipt text;
  r pharmacy_goods_receipts%ROWTYPE;
  v_lines integer;
  v_sum bigint;
  v_bad integer;
BEGIN
  IF TG_TABLE_NAME = 'pharmacy_goods_receipts' THEN
    v_receipt := NEW.id;
  ELSE
    v_receipt := NEW.receipt_id;
  END IF;
  SELECT * INTO r FROM pharmacy_goods_receipts WHERE tenant_id = NEW.tenant_id AND id = v_receipt;
  SELECT count(*), coalesce(sum(line_total_paise), 0) INTO v_lines, v_sum
    FROM pharmacy_goods_receipt_lines WHERE tenant_id = NEW.tenant_id AND receipt_id = v_receipt;
  IF v_lines = 0 THEN
    RAISE EXCEPTION 'a goods receipt needs at least one line' USING ERRCODE = '23514';
  END IF;
  IF v_sum <> r.total_paise THEN
    RAISE EXCEPTION 'the receipt total differs from the sum of its lines' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO v_bad
    FROM pharmacy_goods_receipt_lines l
    JOIN pharmacy_stock_batches b ON b.tenant_id = l.tenant_id AND b.id = l.batch_id
    LEFT JOIN pharmacy_stock_movements m ON m.tenant_id = l.tenant_id AND m.id = l.movement_id
   WHERE l.tenant_id = NEW.tenant_id AND l.receipt_id = v_receipt
     AND (b.branch_id <> r.branch_id
          OR b.medicine_id <> l.medicine_id
          OR b.batch_number <> l.batch_number
          OR b.expiry_date <> l.expiry_date
          OR b.units_per_pack <> l.units_per_pack
          OR b.packs_per_box IS DISTINCT FROM l.packs_per_box
          OR b.mrp_per_pack_paise <> l.mrp_per_pack_paise
          OR m.id IS NULL
          OR m.movement_type <> 'PURCHASE'
          OR m.batch_id <> l.batch_id
          OR m.receipt_id <> l.receipt_id
          OR m.quantity_delta <> l.quantity_units
          OR m.cost_per_pack_paise <> l.cost_per_pack_paise);
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'a receipt line does not match its batch and its purchase movement' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER pharmacy_goods_receipts_check AFTER INSERT ON pharmacy_goods_receipts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pharmacy_receipt_check();
CREATE CONSTRAINT TRIGGER pharmacy_goods_receipt_lines_check AFTER INSERT ON pharmacy_goods_receipt_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pharmacy_receipt_check();

-- ---------------------------------------------------------------------------------------------
-- Append-only: no update, no delete, no truncate (owner too)
-- ---------------------------------------------------------------------------------------------

CREATE TRIGGER pharmacy_goods_receipts_refuse_update BEFORE UPDATE ON pharmacy_goods_receipts
  FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_mutation();
CREATE TRIGGER pharmacy_goods_receipts_refuse_delete BEFORE DELETE ON pharmacy_goods_receipts
  FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_mutation();
CREATE TRIGGER pharmacy_goods_receipts_refuse_truncate BEFORE TRUNCATE ON pharmacy_goods_receipts
  FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();

CREATE TRIGGER pharmacy_goods_receipt_lines_refuse_update BEFORE UPDATE ON pharmacy_goods_receipt_lines
  FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_mutation();
CREATE TRIGGER pharmacy_goods_receipt_lines_refuse_delete BEFORE DELETE ON pharmacy_goods_receipt_lines
  FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_mutation();
CREATE TRIGGER pharmacy_goods_receipt_lines_refuse_truncate BEFORE TRUNCATE ON pharmacy_goods_receipt_lines
  FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();

CREATE TRIGGER pharmacy_stock_movements_refuse_update BEFORE UPDATE ON pharmacy_stock_movements
  FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_mutation();
CREATE TRIGGER pharmacy_stock_movements_refuse_delete BEFORE DELETE ON pharmacy_stock_movements
  FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_mutation();
CREATE TRIGGER pharmacy_stock_movements_refuse_truncate BEFORE TRUNCATE ON pharmacy_stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();

CREATE TRIGGER pharmacy_stock_batches_refuse_delete BEFORE DELETE ON pharmacy_stock_batches
  FOR EACH ROW EXECUTE FUNCTION pharmacy_refuse_mutation();
CREATE TRIGGER pharmacy_stock_batches_refuse_truncate BEFORE TRUNCATE ON pharmacy_stock_batches
  FOR EACH STATEMENT EXECUTE FUNCTION pharmacy_refuse_truncate();

-- ---------------------------------------------------------------------------------------------
-- The pack structure of a medicine that has stock cannot change (a different pack is a new medicine)
-- ---------------------------------------------------------------------------------------------

CREATE FUNCTION pharmacy_medicine_structure_lock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (NEW.unit IS DISTINCT FROM OLD.unit
      OR NEW.units_per_pack <> OLD.units_per_pack
      OR NEW.packs_per_box IS DISTINCT FROM OLD.packs_per_box)
     AND EXISTS (SELECT 1 FROM pharmacy_stock_batches WHERE tenant_id = OLD.tenant_id AND medicine_id = OLD.id) THEN
    RAISE EXCEPTION 'pack_structure_locked: the medicine already has stock' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER medicines_pack_structure_lock BEFORE UPDATE ON medicines
  FOR EACH ROW EXECUTE FUNCTION pharmacy_medicine_structure_lock();

-- ---------------------------------------------------------------------------------------------
-- Reconcile: every batch against the sum of its movements
-- ---------------------------------------------------------------------------------------------

CREATE VIEW pharmacy_stock_reconcile WITH (security_invoker = true) AS
SELECT b.tenant_id,
       b.branch_id,
       b.medicine_id,
       b.id AS batch_id,
       b.quantity_on_hand,
       coalesce(sum(m.quantity_delta), 0)::integer AS movements_sum,
       b.quantity_on_hand - coalesce(sum(m.quantity_delta), 0)::integer AS difference
  FROM pharmacy_stock_batches b
  LEFT JOIN pharmacy_stock_movements m ON m.tenant_id = b.tenant_id AND m.batch_id = b.id
 GROUP BY b.tenant_id, b.branch_id, b.medicine_id, b.id, b.quantity_on_hand;

GRANT SELECT ON pharmacy_stock_reconcile TO hospigo_app;
GRANT ALL ON pharmacy_stock_reconcile TO hospigo_owner;
