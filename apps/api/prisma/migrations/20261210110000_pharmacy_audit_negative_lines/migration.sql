-- Pharmacy stock audit with negative stock (10 Dec 2026).
--
-- A batch can be below 0 after a sale shortfall (migration 20261210100000_pharmacy_negative_stock). The audit now lists
-- such a batch too, with the negative number as the system figure, and posts counted minus that figure (the count itself
-- is still 0 or more). So the two ">= 0" limits on the audit LINES must go:
--   1. pharmacy_stock_audit_lines_system_chk          (system_units >= 0)
--   2. the ">= 0" part of pharmacy_stock_audit_lines_snapshot_chk (count_system_quantity >= 0); the part that says a count
--      and its snapshot are set together stays exactly as it was.
-- Nothing else changes: no table, no column, no trigger, no RLS policy, no grant. The counted figure keeps its limits
-- (0 to 1,000,000).

ALTER TABLE "pharmacy_stock_audit_lines" DROP CONSTRAINT "pharmacy_stock_audit_lines_system_chk";

ALTER TABLE "pharmacy_stock_audit_lines" DROP CONSTRAINT "pharmacy_stock_audit_lines_snapshot_chk";
ALTER TABLE "pharmacy_stock_audit_lines"
  ADD CONSTRAINT "pharmacy_stock_audit_lines_snapshot_chk"
    CHECK (("counted_units" IS NULL) = ("count_system_quantity" IS NULL));
