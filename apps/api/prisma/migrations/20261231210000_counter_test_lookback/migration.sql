-- How many days a lab test is remembered between the outpatient counter and the ward: a test billed this long
-- before an admission warns when it is ordered again, and an inpatient test marked done this long ago asks before
-- the counter bills it. 1 is what the product did with a fixed number. No new grant: opd_settings already gives
-- the application SELECT, INSERT and UPDATE on the whole table, and its row level security covers the column.
ALTER TABLE "opd_settings"
  ADD COLUMN "counter_test_lookback_days" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "opd_settings"
  ADD CONSTRAINT "opd_settings_counter_test_lookback_chk"
  CHECK ("counter_test_lookback_days" >= 1 AND "counter_test_lookback_days" <= 30);
