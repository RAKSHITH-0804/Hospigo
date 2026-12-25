/**
 * What every IPD money action does the same way: run in one transaction, lock the admission, refuse money on
 * one that is over or whose discounts are above its charges, and write an audit line that holds no amount.
 */
import type { TenantDb, TenantTx } from '../../database/tenant-db';
import type { IpdDiscount, Prisma } from '../../generated/prisma';
import type { IpdActor } from './ipd-actor';
import {
  chargesOf,
  isOver,
  liveCharges,
  lockAdmission,
  type AdmissionStay,
} from './ipd-bring-up-to-date';
import { conflict, isRuleViolation, isUniqueViolation } from './ipd-errors';

export const discountsOf = (tx: TenantTx, tenantId: string, admissionId: string) =>
  tx.ipdDiscount.findMany({
    where: { tenantId, admissionId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

export function liveDiscounts(rows: readonly IpdDiscount[]): IpdDiscount[] {
  const reversed = new Set(rows.map((r) => r.reversesId).filter(Boolean));
  return rows.filter((r) => r.entryType === 'DISCOUNT' && !reversed.has(r.id));
}

export const sum = (rows: readonly { amountPaise: number }[]) =>
  rows.reduce((total, r) => total + r.amountPaise, 0);

/** What the standing charges and discounts come to, read inside the caller's transaction. */
export async function totalsOf(tx: TenantTx, tenantId: string, admissionId: string) {
  const [charges, discounts] = await Promise.all([
    chargesOf(tx, tenantId, admissionId),
    discountsOf(tx, tenantId, admissionId),
  ]);
  return { charges: sum(liveCharges(charges)), discounts: sum(liveDiscounts(discounts)) };
}

/**
 * One money action in one transaction. The admission is locked first, so a unique violation can only be a key
 * used on another admission; a database rule that refuses the change becomes a clean 409.
 */
export async function moneyWrite<T>(
  tenantDb: TenantDb,
  fn: (tx: TenantTx) => Promise<T>,
): Promise<T> {
  try {
    return await tenantDb.withTenant(fn, { timeoutMs: 15_000 });
  } catch (error) {
    if (isUniqueViolation(error)) return conflict('REQUEST_KEY_REUSED');
    if (isRuleViolation(error)) return conflict('RULE_REFUSED');
    throw error;
  }
}

/** Lock the admission of this branch and refuse money on one that is over. */
export async function openAdmission(
  tx: TenantTx,
  actor: IpdActor,
  admissionId: string,
  now: Date,
): Promise<AdmissionStay> {
  const admission = await lockAdmission(tx, actor, admissionId, now);
  assertOpen(admission);
  return admission;
}

export function assertOpen(admission: AdmissionStay): void {
  if (admission.status === 'CANCELLED') conflict('ADMISSION_CANCELLED');
  if (isOver(admission)) conflict('ADMISSION_CLOSED');
}

/** While the discounts are above the charges nothing but taking a discount back is allowed. */
export async function assertDiscountsCovered(tx: TenantTx, tenantId: string, admissionId: string) {
  const totals = await totalsOf(tx, tenantId, admissionId);
  if (totals.discounts > totals.charges) conflict('DISCOUNT_ABOVE_CHARGES');
  return totals;
}

/**
 * A change of the stay (the admission time, a move recorded late) may not take charges away from under the
 * discounts already given: that would freeze the account. Judged by what the change did, inside its own
 * transaction, so the refusal undoes all of it. One that only partly repairs an account already above passes.
 */
export async function assertDiscountsStillCovered(
  tx: TenantTx,
  tenantId: string,
  admissionId: string,
  before: { charges: number },
): Promise<void> {
  const after = await totalsOf(tx, tenantId, admissionId);
  if (after.discounts > after.charges && after.charges < before.charges) {
    conflict('DISCOUNT_ABOVE_CHARGES');
  }
}

/** The audit line of a money action: the IP number and codes, never an amount, a name or a reason. */
export async function auditAdmission(
  tx: TenantTx,
  actor: IpdActor,
  action: string,
  admission: { id: string; ipNumber: string },
  metadata: Prisma.InputJsonObject = {},
): Promise<void> {
  await tx.auditLog.create({
    data: {
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      branchId: actor.branchId,
      action,
      entityType: 'ipd_admission',
      entityId: admission.id,
      entityLabel: admission.ipNumber,
      metadata,
    },
  });
}

/** The deposit money held for each of these admissions (taken less given back). */
export async function heldByAdmission(
  tx: TenantTx,
  tenantId: string,
  admissionIds: string[],
): Promise<Map<string, number>> {
  const where = { tenantId, admissionId: { in: admissionIds } };
  const [paid, back] = await Promise.all([
    tx.payment.groupBy({ by: ['admissionId'], where, _sum: { amountPaise: true } }),
    tx.refund.groupBy({ by: ['admissionId'], where, _sum: { amountPaise: true } }),
  ]);
  const held = new Map(paid.map((r) => [r.admissionId ?? '', r._sum.amountPaise ?? 0]));
  for (const r of back) {
    const id = r.admissionId ?? '';
    held.set(id, (held.get(id) ?? 0) - (r._sum.amountPaise ?? 0));
  }
  return held;
}

/** The deposit money of an admission: taken, given back, and still held. */
export async function depositTotals(tx: TenantTx, tenantId: string, admissionId: string) {
  const where = { tenantId, admissionId };
  const [paid, back] = await Promise.all([
    tx.payment.aggregate({ where, _sum: { amountPaise: true } }),
    tx.refund.aggregate({ where, _sum: { amountPaise: true } }),
  ]);
  const depositPaise = paid._sum.amountPaise ?? 0;
  const refundedPaise = back._sum.amountPaise ?? 0;
  return { depositPaise, refundedPaise, heldPaise: depositPaise - refundedPaise };
}
