/**
 * What one visit or one procedure costs on a day: the amount an Admin set for that one visit if there is one,
 * else the doctor's visit fee in force then, or the price of the
 * item in force by the end of that day. A day before the first one takes the first, but only one that has
 * already started: a fee or price dated in the future is never charged early. 0 means none.
 */
import type { TenantTx } from '../../database/tenant-db';
import type { IpdTallyEntry } from '../../generated/prisma';
import { localDate, startOfLocalDay } from '../opd-prices/local-date';
import type { IpdActor } from './ipd-actor';
import { addDays, amountOn, type DatedAmount } from './ipd-day-count';
import { doctorKey } from './ipd-doctors';

export type PricedEntry = Pick<
  IpdTallyEntry,
  'id' | 'kind' | 'doctorProfileId' | 'visitingDoctorId' | 'chargeItemId' | 'tallyDate'
>;

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

export async function priceBook(
  tx: TenantTx,
  actor: IpdActor,
  entries: readonly PricedEntry[],
  zone: string,
  now: Date,
): Promise<(entry: PricedEntry) => number> {
  const today = localDate(now, zone);
  const doctors = [...new Set(entries.flatMap((e) => e.doctorProfileId ?? []))];
  const outside = [...new Set(entries.flatMap((e) => e.visitingDoctorId ?? []))];
  const items = [...new Set(entries.flatMap((e) => (e.chargeItemId ? [e.chargeItemId] : [])))];
  const [fees, prices, overrides] = await Promise.all([
    tx.ipdDoctorVisitFee.findMany({
      where: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        OR: [{ doctorProfileId: { in: doctors } }, { visitingDoctorId: { in: outside } }],
      },
      orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }],
    }),
    tx.chargeItemPrice.findMany({
      where: { tenantId: actor.tenantId, chargeItemId: { in: items } },
      orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }],
    }),
    outside.length > 0
      ? tx.ipdVisitFeeOverride.findMany({
          where: { tenantId: actor.tenantId, tallyEntryId: { in: entries.map((e) => e.id) } },
          orderBy: { number: 'asc' },
        })
      : [],
  ]);
  // the newest amount of a visit wins
  const changed = new Map(overrides.map((o) => [o.tallyEntryId, o.pricePaise]));
  const byDoctor = new Map<string, DatedAmount[]>();
  for (const f of fees.filter((fee) => dayOf(fee.effectiveFrom) <= today)) {
    const list = byDoctor.get(doctorKey(f)) ?? [];
    list.push({ effectiveFrom: dayOf(f.effectiveFrom), paise: f.feePaise });
    byDoctor.set(doctorKey(f), list);
  }
  return (entry) => {
    const date = dayOf(entry.tallyDate);
    if (entry.kind === 'VISIT') {
      return changed.get(entry.id) ?? amountOn(byDoctor.get(doctorKey(entry)) ?? [], date);
    }
    const own = prices.filter((p) => p.chargeItemId === entry.chargeItemId);
    const end = startOfLocalDay(addDays(date, 1), zone);
    const inForce =
      own.filter((p) => p.effectiveFrom < end).at(-1) ?? own.find((p) => p.effectiveFrom <= now);
    return inForce?.amountPaise ?? 0;
  };
}
