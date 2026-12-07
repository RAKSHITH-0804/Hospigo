import type { TenantTx } from '../../database/tenant-db';
import { PharmacyErrorCode, pharmacyError } from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';

/**
 * The open shift of this person at this branch, for a sale, a dues payment or a refund. With the hospital setting
 * "require an open shift" a missing shift is a 409 (SHIFT_REQUIRED); without it the money simply has no shift.
 */
export async function shiftForMoney(tx: TenantTx, actor: PharmacyActor): Promise<string | null> {
  const shift = await tx.pharmacyShift.findFirst({
    where: {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      userId: actor.userId,
      status: 'OPEN',
    },
    select: { id: true },
  });
  if (shift) return shift.id;
  const settings = await tx.pharmacySettings.findUnique({
    where: { tenantId: actor.tenantId },
    select: { requireOpenShift: true },
  });
  if (settings?.requireOpenShift) {
    throw pharmacyError(409, PharmacyErrorCode.CONFLICT, { reason: 'SHIFT_REQUIRED' });
  }
  return null;
}
