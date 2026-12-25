-- Inpatient procedure items, step 1 (docs/ipd/procedure-items-plan.md): Injection, Dressing, Nebulisation are a
-- type of their own, so the OPD lists that ask for lab tests and scans leave them out by themselves.
--
-- Alone in its migration: a new enum value cannot be used in the transaction that adds it. Removing it later is
-- not practical; going back means switching the items off.
ALTER TYPE "charge_item_kind" ADD VALUE 'PROCEDURE';
