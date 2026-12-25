-- Inpatient orders (docs/ipd/orders-plan.md): the new enum values, alone, so that the next migration may use them.
ALTER TYPE "investigation_order_status" ADD VALUE 'ON_ADMISSION';
ALTER TYPE "ipd_charge_source" ADD VALUE 'ORDER';
ALTER TYPE "ipd_charge_kind" ADD VALUE 'INVESTIGATION';
