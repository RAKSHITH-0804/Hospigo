-- IPD Phase 3B: an admission made in error is cancelled, not deleted.
-- Alone in its own migration: PostgreSQL cannot use a new enum value in the transaction that adds it.
ALTER TYPE "ipd_admission_status" ADD VALUE 'CANCELLED';
