-- IPD: an admission that still holds deposit money is never cancelled, whoever asks. The application checks
-- first; this holds it in the database, for the owner login too. "Still holds" is ipd_deposit_left: deposits,
-- less refunds, less what was applied to a bill.
--
-- The update itself locks the admission row, the lock a deposit and a refund take, so of two at once the second
-- waits and then sees what the first did: a deposit finds the admission cancelled, or the cancel finds the
-- money. SECURITY DEFINER because only the table owner may call ipd_deposit_left.
CREATE FUNCTION ipd_admissions_guard_cancel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM opd_assert_tenant(NEW.tenant_id);
  -- an older snapshot could miss a deposit committed while this update waited for the row
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'an admission is cancelled only in a read committed transaction' USING ERRCODE = '23514';
  END IF;
  IF ipd_deposit_left(NEW.tenant_id, NEW.id) > 0 THEN
    RAISE EXCEPTION 'an admission that holds deposit money cannot be cancelled' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION ipd_admissions_guard_cancel() FROM PUBLIC;
CREATE TRIGGER ipd_admissions_guard_cancel BEFORE UPDATE ON ipd_admissions
  FOR EACH ROW WHEN (NEW.status = 'CANCELLED' AND OLD.status IS DISTINCT FROM 'CANCELLED')
  EXECUTE FUNCTION ipd_admissions_guard_cancel();
