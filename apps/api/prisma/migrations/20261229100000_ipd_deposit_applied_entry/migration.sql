-- IPD Phase 4d: the ledger entry type for a deposit applied to a bill. Nothing writes it until the final bill
-- exists; the checks and sums that must already know it come in the next migrations.
-- Alone in its own migration: PostgreSQL cannot use a new enum value in the transaction that adds it.
ALTER TYPE "ledger_entry_type" ADD VALUE IF NOT EXISTS 'DEPOSIT_APPLIED';
