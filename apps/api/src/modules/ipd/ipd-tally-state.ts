/** Which unsigned tally entries a signature can still apply to. */
import type { TenantTx } from '../../database/tenant-db';

/**
 * Of unsigned entries, those a signature can apply to: not withdrawn by a reversal, and a reversal only when
 * the entry it takes back was signed.
 */
export async function signableOf<T extends { id: string; reversesId: string | null }>(
  tx: TenantTx,
  tenantId: string,
  unsigned: readonly T[],
): Promise<T[]> {
  if (unsigned.length === 0) return [];
  const [reversals, signatures] = await Promise.all([
    tx.ipdTallyEntry.findMany({
      where: { tenantId, reversesId: { in: unsigned.map((e) => e.id) } },
      select: { reversesId: true },
    }),
    tx.ipdTallySignature.findMany({
      where: {
        tenantId,
        tallyEntryId: { in: unsigned.flatMap((e) => (e.reversesId ? [e.reversesId] : [])) },
      },
      select: { tallyEntryId: true },
    }),
  ]);
  const withdrawn = new Set(reversals.map((r) => r.reversesId));
  const signed = new Set(signatures.map((s) => s.tallyEntryId));
  return unsigned.filter((e) => (e.reversesId ? signed.has(e.reversesId) : !withdrawn.has(e.id)));
}
