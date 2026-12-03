import type { TenantTx } from '../../../database/tenant-db';

/**
 * One lock per hospital, branch and medicine, held to the end of the transaction. Receiving stock and switching
 * the medicine on or off for the branch both take it, so they run one after the other: a receipt can never slip
 * in after a medicine was switched off, and a switch never lands in the middle of a receipt.
 */
export async function lockMedicineBranch(
  tx: TenantTx,
  tenantId: string,
  branchId: string,
  medicineId: string,
): Promise<void> {
  const key = `${tenantId}|${branchId}|${medicineId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}
