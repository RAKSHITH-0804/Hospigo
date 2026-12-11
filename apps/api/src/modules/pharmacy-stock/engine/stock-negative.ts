/**
 * Negative stock, the two small rules that need no database (so they are tested on their own).
 *
 *   1. Where a sale shortfall goes: the batch a NORMAL SALE would use: not expired AND outside the expiry stop window,
 *      earliest expiry first (ties: the older batch). The batch may hold 0 units (all stock is used up first).
 *      A medicine of Schedule H1 or X never goes short (the register needs real stock), and a medicine with no
 *      sellable batch at all has nowhere to put the shortfall: both are refused with a clear reason.
 *   2. How a receipt offsets it: the received units first fill the negative batches (nearest expiry first), only as
 *      far as the receipt covers. A receipt of 100 over -10 leaves 90 on the new batch and 0 on the old one; a receipt
 *      of 6 over -10 leaves 0 on the new batch and -4 on the old one.
 */

export const SHORTFALL_BLOCKED_SCHEDULES: readonly string[] = ['H1', 'NARCOTIC'];

export type ShortfallCandidate = {
  id: string;
  /** YYYY-MM-DD */
  expiryDate: string;
  createdAt: Date;
  quantityOnHand: number;
};

export type ShortfallVerdict<T extends ShortfallCandidate> =
  { ok: true; batch: T } | { ok: false; reason: 'RESTRICTED_SCHEDULE' | 'NO_SELLABLE_BATCH' };

/** The batch that takes a sale shortfall, or the reason there is none. */
export function shortfallVerdict<T extends ShortfallCandidate>(input: {
  schedule: string;
  candidates: readonly T[];
  /** the hospital day, YYYY-MM-DD */
  today: string;
  /** True when a batch with this expiry (YYYY-MM-DD) may be sold today: outside the expiry stop window. */
  isSellable: (expiryDate: string) => boolean;
}): ShortfallVerdict<T> {
  if (SHORTFALL_BLOCKED_SCHEDULES.includes(input.schedule)) {
    return { ok: false, reason: 'RESTRICTED_SCHEDULE' };
  }
  const usable = input.candidates
    .filter((b) => b.expiryDate >= input.today && input.isSellable(b.expiryDate))
    .sort(
      (a, b) =>
        a.expiryDate.localeCompare(b.expiryDate) ||
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.id.localeCompare(b.id),
    );
  const first = usable[0];
  return first ? { ok: true, batch: first } : { ok: false, reason: 'NO_SELLABLE_BATCH' };
}

export type NegativeBatch = {
  id: string;
  /** below 0 */
  quantityOnHand: number;
  expiryDate: string;
  createdAt: Date;
};

/** How many of the received units go to which negative batch (nearest expiry first); never more than the receipt covers. */
export function offsetPlan(
  receivedUnits: number,
  negatives: readonly NegativeBatch[],
): Array<{ batchId: string; units: number }> {
  let left = Math.max(0, Math.floor(receivedUnits));
  const out: Array<{ batchId: string; units: number }> = [];
  const ordered = [...negatives]
    .filter((b) => b.quantityOnHand < 0)
    .sort(
      (a, b) =>
        a.expiryDate.localeCompare(b.expiryDate) ||
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.id.localeCompare(b.id),
    );
  for (const b of ordered) {
    if (left === 0) break;
    const units = Math.min(left, -b.quantityOnHand);
    out.push({ batchId: b.id, units });
    left -= units;
  }
  return out;
}
