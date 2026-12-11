-- Pharmacy prescription inbox: an index for "the newest completed prescriptions of a branch".
-- The inbox reads completed consultations of one branch, newest first, a page at a time. Without this index the page
-- query read every consultation of the hospital (120 ms with 20 000 prescriptions, 140 ms with 40 000); with it the
-- page is 2 ms at any size. (The total is still counted, which is a scan of the lookback window and takes 0.2 s at
-- 20 000 rows after the "open" filter was written as NOT EXISTS.)
-- No grant or policy change: it is only an index on an existing table.
CREATE INDEX "consultations_inbox_idx"
  ON "consultations" ("tenant_id", "branch_id", "completed_at" DESC, "id" DESC)
  WHERE "status" = 'COMPLETED';
