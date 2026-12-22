-- IPD Phase 1: the hospital and the series of a number setting never change.
--
-- The guard of Step 8c refuses a new reset rule or year start once a number of the series exists, but it looks
-- the counter up by the series of the row. Renaming a row to a series with no numbers, changing the rule and
-- renaming it back went round that guard, and a fourth series (IP_ADMISSION) makes a free name more likely.
-- No route changes the series; this closes it in the database, for every login. The value a counter depends on
-- (number_series) is already frozen the same way. No grant or role change.
CREATE OR REPLACE FUNCTION refuse_number_series_settings_key_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF (NEW.tenant_id, NEW.series) IS DISTINCT FROM (OLD.tenant_id, OLD.series) THEN
    RAISE EXCEPTION 'a number series setting keeps its hospital and series' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER number_series_settings_keys_frozen
  BEFORE UPDATE ON number_series_settings
  FOR EACH ROW EXECUTE FUNCTION refuse_number_series_settings_key_change();
