/**
 * What one visit or one procedure costs on a day: the doctor's visit fee in force then (the first one for an
 * earlier day), or the price of the item in force by the end of that day (else its first price). 0 means none.
 */
import type { TenantTx } from '../../database/tenant-db';
import type { IpdTallyEntry } from '../../generated/prisma';
import { startOfLocalDay } from '../opd-prices/local-date';
import type { IpdActor } from './ipd-actor';
import { addDays, amountOn, type DatedAmount } from './ipd-day-count';

export type PricedEntry = Pick<
  IpdTallyEntry,
  'kind' | 'doctorProfileId' | 'chargeItemId' | 'tallyDate'
>;

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

export async function priceBook(
  tx: TenantTx,
  actor: IpdActor,
  entries: readonly PricedEntry[],
  zone: string,
): Promise<(entry: PricedEntry) => number> {
  const doctors = [...new Set(entries.map((e) => e.doctorProfileId))];
  const items = [...new Set(entries.flatMap((e) => (e.chargeItemId ? [e.chargeItemId] : [])))];
  const [fees, prices] = await Promise.all([
    tx.ipdDoctorVisitFee.findMany({
      where: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        doctorProfileId: { in: doctors },
      },
      orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }],
    }),
    tx.chargeItemPrice.findMany({
      where: { tenantId: actor.tenantId, chargeItemId: { in: items } },
      orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }],
    }),
  ]);
  const byDoctor = new Map<string, DatedAmount[]>();
  for (const f of fees) {
    const list = byDoctor.get(f.doctorProfileId) ?? [];
    list.push({ effectiveFrom: dayOf(f.effectiveFrom), paise: f.feePaise });
    byDoctor.set(f.doctorProfileId, list);
  }
  return (entry) => {
    const date = dayOf(entry.tallyDate);
    if (entry.kind === 'VISIT') return amountOn(byDoctor.get(entry.doctorProfileId) ?? [], date);
    const own = prices.filter((p) => p.chargeItemId === entry.chargeItemId);
    const end = startOfLocalDay(addDays(date, 1), zone);
    const inForce = own.filter((p) => p.effectiveFrom < end).at(-1) ?? own[0];
    return inForce?.amountPaise ?? 0;
  };
}
