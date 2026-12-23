-- IPD Phase 4f: a tally charge points at its entry, and only a doctor's signature puts it on the bill or takes it
-- off again (only signed days reach the final bill). No tally charge exists before this migration.

ALTER TABLE "ipd_charges"
  ADD CONSTRAINT "ipd_charges_tally_fkey" FOREIGN KEY ("tenant_id", "tally_entry_id", "admission_id")
    REFERENCES "ipd_tally_entries"("tenant_id", "id", "admission_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ipd_charges_tally_required_chk" CHECK ("source" <> 'TALLY' OR "tally_entry_id" IS NOT NULL);

CREATE FUNCTION ipd_charges_guard_tally()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  e record;
BEGIN
  IF NEW.entry_type = 'CHARGE' THEN
    -- the signed entry itself, the same day, count and kind
    SELECT t.reverses_id, t.kind::text AS kind, t.tally_date, t.quantity INTO e
      FROM ipd_tally_entries t
      JOIN ipd_tally_signatures s ON s.tenant_id = t.tenant_id AND s.tally_entry_id = t.id
     WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.tally_entry_id;
    IF NOT FOUND OR e.reverses_id IS NOT NULL OR e.tally_date <> NEW.charge_date OR e.quantity <> NEW.quantity
       OR NEW.kind::text <> (CASE e.kind WHEN 'VISIT' THEN 'CONSULTANT_VISIT' ELSE 'PROCEDURE' END) THEN
      RAISE EXCEPTION 'only a signed tally entry is charged' USING ERRCODE = '23514';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM ipd_tally_entries r
      JOIN ipd_tally_signatures s ON s.tenant_id = r.tenant_id AND s.tally_entry_id = r.id
     WHERE r.tenant_id = NEW.tenant_id AND r.reverses_id = NEW.tally_entry_id
  ) OR NOT EXISTS (
    -- the charge taken back is the one of that entry, so one signed reversal takes off only its own charge
    SELECT 1 FROM ipd_charges c
     WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.reverses_id AND c.tally_entry_id = NEW.tally_entry_id
  ) THEN
    RAISE EXCEPTION 'a tally charge is taken back only by a signed reversal' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER ipd_charges_guard_tally BEFORE INSERT ON ipd_charges
  FOR EACH ROW WHEN (NEW.source = 'TALLY') EXECUTE FUNCTION ipd_charges_guard_tally();
