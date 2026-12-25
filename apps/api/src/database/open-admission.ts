import type { TenantTx } from './tenant-db';

/** The statuses of a patient who is still in hospital. */
const IN_HOSPITAL = ['ADMITTED', 'DISCHARGE_REQUESTED'] as const;

/** How long a test marked done still counts as charged, when the counter is about to bill the same one. */
const DONE_STILL_ASKS_MS = 86_400_000;

/**
 * Of these items, those an inpatient order has already charged to the admission: waiting (or a scan, whose order
 * stays ORDERED), or marked done in the last day. Keys are `${admissionId}:${chargeItemId}`.
 */
export async function orderedOnAdmission(
  tx: TenantTx,
  tenantId: string,
  admissionIds: string[],
  chargeItemIds: string[],
  now: Date,
): Promise<Set<string>> {
  if (admissionIds.length === 0) return new Set();
  const rows = await tx.ipdOrder.findMany({
    where: {
      tenantId,
      admissionId: { in: admissionIds },
      chargeItemId: { in: chargeItemIds },
      OR: [
        { status: 'ORDERED' },
        { status: 'DONE', doneAt: { gte: new Date(now.getTime() - DONE_STILL_ASKS_MS) } },
      ],
    },
    select: { admissionId: true, chargeItemId: true },
  });
  return new Set(rows.map((r) => `${r.admissionId}:${r.chargeItemId}`));
}

/**
 * The patient's open admission of this branch, or null. Inpatient orders are raised with that admission row
 * locked, so the outpatient counter and reception ask here too (they may not import the inpatient module).
 * With `lock`, the row is locked to the end of the transaction, so a counter bill and an inpatient order of the
 * same patient happen one after the other.
 */
export async function openAdmissionOf(
  tx: TenantTx,
  where: { tenantId: string; branchId: string; patientId: string },
  options: { lock?: Date } = {},
): Promise<{ id: string; ipNumber: string } | null> {
  const open = { ...where, status: { in: [...IN_HOSPITAL] } };
  if (options.lock) {
    // the update itself takes the row lock
    await tx.ipdAdmission.updateMany({ where: open, data: { updatedAt: options.lock } });
  }
  return tx.ipdAdmission.findFirst({
    where: open,
    orderBy: { createdAt: 'asc' },
    select: { id: true, ipNumber: true },
  });
}
