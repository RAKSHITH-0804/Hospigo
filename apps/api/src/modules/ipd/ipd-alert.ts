/**
 * The bill alert: an admission is marked when its net charges (posted, plus finished days not yet added, less
 * discounts) reach the branch's alert amount. An amount of 0 means no alert. No bill and no message is made.
 */
import type { TenantTx } from '../../database/tenant-db';
import type { IpdActor } from './ipd-actor';
import { differences, dueFrom, isOver, liveCharges, loadBranchRates } from './ipd-bring-up-to-date';
import { liveDiscounts, sum } from './ipd-money.shared';

export async function alertAmount(tx: TenantTx, actor: IpdActor): Promise<number> {
  const settings = await tx.ipdSettings.findUnique({
    where: { tenantId_branchId: { tenantId: actor.tenantId, branchId: actor.branchId } },
    select: { billAlertPaise: true },
  });
  return settings?.billAlertPaise ?? 0;
}

export const reachesAlert = (netPaise: number, alertPaise: number): boolean =>
  alertPaise > 0 && netPaise >= alertPaise;

/** Rows grouped once, so a full bed board does not search the whole list for each bed. */
function byAdmission<T extends { admissionId: string }>(rows: readonly T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.admissionId);
    if (group) group.push(row);
    else groups.set(row.admissionId, [row]);
  }
  return groups;
}

/** Which of these admissions of the branch have reached the alert amount, read in a few queries. */
export async function alertedAdmissions(
  tx: TenantTx,
  actor: IpdActor,
  admissionIds: string[],
  now: Date,
  zone: string,
): Promise<Set<string>> {
  const alert = await alertAmount(tx, actor);
  if (alert <= 0 || admissionIds.length === 0) return new Set();
  const scope = { tenantId: actor.tenantId, branchId: actor.branchId };
  const where = { ...scope, admissionId: { in: admissionIds } };
  const [admissions, rates, charges, discounts] = await Promise.all([
    tx.ipdAdmission.findMany({
      where: { ...scope, id: { in: admissionIds } },
      include: { assignments: { orderBy: [{ fromAt: 'asc' }, { createdAt: 'asc' }] } },
    }),
    loadBranchRates(tx, actor.tenantId, actor.branchId),
    tx.ipdCharge.findMany({
      where,
      orderBy: [{ chargeDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    }),
    tx.ipdDiscount.findMany({ where }),
  ]);
  const marked = new Set<string>();
  const chargesBy = byAdmission(charges);
  const discountsBy = byAdmission(discounts);
  for (const admission of admissions) {
    const own = chargesBy.get(admission.id) ?? [];
    const next = isOver(admission)
      ? { reverse: [], post: [] }
      : differences(dueFrom(admission, rates, now, zone), own, admission.assignments);
    const pending = next.post.reduce((total, l) => total + l.paise, 0) - sum(next.reverse);
    const given = sum(liveDiscounts(discountsBy.get(admission.id) ?? []));
    if (reachesAlert(sum(liveCharges(own)) + pending - given, alert)) marked.add(admission.id);
  }
  return marked;
}
