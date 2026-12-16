-- Two new kinds of visit. They are added here, alone, because a new enum value cannot be used in the transaction
-- that adds it; the next migration uses SCAN_ORDER.
--
--   SCAN_ORDER     Radiology: the reception raised a scan without a consultation (another day, an emergency). It has no
--                  token, no consultation bill and never joins the queue.
--   REPORT_REVIEW  OPD: the patient comes back with a scan report. No token, no fee. (Used by a later step.)
ALTER TYPE "visit_type" ADD VALUE IF NOT EXISTS 'SCAN_ORDER';
ALTER TYPE "visit_type" ADD VALUE IF NOT EXISTS 'REPORT_REVIEW';
