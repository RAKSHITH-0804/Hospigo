-- IPD Phase 1: the IP (inpatient) number series.
--
-- The new value is added here, alone, because a new enum value cannot be used in the transaction that adds it.
-- Nothing else changes: the series uses the same tables as the bill, receipt and refund numbers
-- (number_series_settings and number_series, both with forced row level security by hospital) and the same
-- protections (a counter only moves forward and is never deleted; the reset rule and the year start lock after
-- the first number). No grant or role changes: hospigo_hq and hospigo_patient have none on these tables.
ALTER TYPE "number_series_kind" ADD VALUE IF NOT EXISTS 'IP_ADMISSION';
