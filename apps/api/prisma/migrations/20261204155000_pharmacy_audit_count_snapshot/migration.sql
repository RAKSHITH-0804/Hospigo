-- Pharmacy P4(b) fix (audit finding H1): a count carries the batch quantity the system held when the count was typed.
--
-- pharmacy_stock_audit_lines.count_system_quantity: set together with the counted quantity, in the same update, and
-- NULL exactly while the line is uncounted. The approval posts counted minus THIS number (not minus the quantity at the
-- start of the audit), so a sale or receipt that happened before the count is typed is never taken off twice. If the
-- batch has moved since the count was typed the line must be counted again (a recount stores a new snapshot).
--
-- Grants: hospigo_app may update the new column like the other count columns; nothing else changes.

ALTER TABLE "pharmacy_stock_audit_lines" ADD COLUMN "count_system_quantity" INTEGER;

-- Counts that exist already (an audit still open): their snapshot is the quantity the audit began with.
ALTER TABLE "pharmacy_stock_audit_lines" DISABLE TRIGGER "pharmacy_stock_audit_lines_biu";
UPDATE "pharmacy_stock_audit_lines" SET "count_system_quantity" = "system_units" WHERE "counted_units" IS NOT NULL;
ALTER TABLE "pharmacy_stock_audit_lines" ENABLE TRIGGER "pharmacy_stock_audit_lines_biu";

ALTER TABLE "pharmacy_stock_audit_lines"
  ADD CONSTRAINT "pharmacy_stock_audit_lines_snapshot_chk"
    CHECK (("counted_units" IS NULL) = ("count_system_quantity" IS NULL)
           AND ("count_system_quantity" IS NULL OR "count_system_quantity" >= 0));

GRANT UPDATE ("count_system_quantity") ON TABLE pharmacy_stock_audit_lines TO hospigo_app;
