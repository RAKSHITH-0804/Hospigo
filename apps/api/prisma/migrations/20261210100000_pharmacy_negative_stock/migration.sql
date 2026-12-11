-- Pharmacy negative stock (10 Dec 2026): billing continues when the shelf count is short.
--
-- Example: 20 Dolo 650 are entered, the patient needs 30 and this morning's delivery is not entered yet. The
-- pharmacist gives 10 from the new box and bills 30. The sale is posted as a normal SALE movement for the full 30; the
-- batch with the nearest expiry (not expired) goes to -10 until the goods are received. The receipt then offsets it.
--
-- What changes, and only this:
--   1. pharmacy_stock_batches_quantity_chk (quantity_on_hand >= 0) is dropped.
--   2. pharmacy_stock_movements_after_chk (quantity_after >= 0) is dropped.
--   3. The movement trigger no longer refuses a result below 0 in two cases: a SALE (the sale service decides, it
--      never does it for Schedule H1 or X, and it posts the full quantity) and a movement that ADDS stock to a batch
--      that is already negative (a receipt offset, a return). Every other movement (write-off, expired, supplier
--      return, transfer out, a manual adjustment that lowers) still refuses to go below 0, so a negative comes ONLY
--      from a sale shortfall.
-- Nothing else is touched: no table, no column, no RLS policy, no grant. The function keeps SECURITY DEFINER and its
-- pinned search_path (the catalog test pharmacy-function-safety-db.spec.ts still passes).

ALTER TABLE "pharmacy_stock_batches" DROP CONSTRAINT "pharmacy_stock_batches_quantity_chk";
ALTER TABLE "pharmacy_stock_movements" DROP CONSTRAINT "pharmacy_stock_movements_after_chk";

CREATE OR REPLACE FUNCTION pharmacy_stock_movements_before_insert()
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

  -- Below 0 only for a sale shortfall, or for stock added to a batch that is already negative.
  IF b.quantity_on_hand + NEW.quantity_delta < 0
     AND NOT (NEW.movement_type = 'SALE' OR (NEW.quantity_delta > 0 AND b.quantity_on_hand < 0)) THEN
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
