/**
 * "Bring this admission up to date": make the posted daily charges (room rent, nursing, duty doctor) equal
 * what the finished days of the stay should carry. Safe to run any number of times.
 *
 * - It locks the admission row first, so two runs, a transfer or a cancel wait for each other.
 * - Nothing is changed: a day that is wrong gets a reversal and, if due, a new charge with the next
 *   revision. Hand-entered and tally charges are never touched.
 * - It is called from a POST or inside a change of the stay, never by opening a page.
 */
import type { IpdAdmission, IpdBedAssignment, IpdCharge, Prisma } from '../../generated/prisma';
import type { TenantTx } from '../../database/tenant-db';
import { OPD_SETTINGS_DEFAULTS } from '../opd-masters/opd-settings.defaults';
import type { IpdActor } from './ipd-actor';
import {
  dueLines,
  type DatedAmount,
  type DueLine,
  type Stay,
  type StayRates,
} from './ipd-day-count';
import { notFound } from './ipd-errors';
import { IPD_AUDIT } from './ipd.config';
import { OVER_STATUSES } from './ipd-occupancy';

export type AdmissionStay = IpdAdmission & { assignments: IpdBedAssignment[] };

const day = (date: Date) => date.toISOString().slice(0, 10);
export const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);

export async function hospitalZone(tx: TenantTx, tenantId: string): Promise<string> {
  const opd = await tx.opdSettings.findUnique({ where: { tenantId } });
  return opd?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone;
}

/**
 * Lock the admission of this branch until the transaction ends, and read it with its beds. Touching the row
 * takes the lock; a cancelled admission is left untouched (it never changes, and nothing can be added to it).
 */
export async function lockAdmission(
  tx: TenantTx,
  actor: IpdActor,
  admissionId: string,
  now: Date,
): Promise<AdmissionStay> {
  await tx.ipdAdmission.updateMany({
    where: {
      id: admissionId,
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      status: { not: 'CANCELLED' },
    },
    data: { updatedAt: now },
  });
  return readAdmission(tx, actor, admissionId);
}

export async function readAdmission(
  tx: TenantTx,
  actor: IpdActor,
  admissionId: string,
): Promise<AdmissionStay> {
  const row = await tx.ipdAdmission.findFirst({
    where: { id: admissionId, tenantId: actor.tenantId, branchId: actor.branchId },
    include: { assignments: { orderBy: [{ fromAt: 'asc' }, { createdAt: 'asc' }] } },
  });
  return row ?? notFound();
}

export const isOver = (admission: IpdAdmission): boolean =>
  (OVER_STATUSES as readonly string[]).includes(admission.status);

/** The charges that stand: a CHARGE that no reversal points at. */
export function liveCharges<T extends Pick<IpdCharge, 'id' | 'entryType' | 'reversesId'>>(
  rows: readonly T[],
): T[] {
  const reversed = new Set(rows.map((r) => r.reversesId).filter(Boolean));
  return rows.filter((r) => r.entryType === 'CHARGE' && !reversed.has(r.id));
}

export const chargesOf = (tx: TenantTx, tenantId: string, admissionId: string) =>
  tx.ipdCharge.findMany({
    where: { tenantId, admissionId },
    orderBy: [{ chargeDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });

/** The dated room rates and daily fees of a branch, and the names of its room categories. */
export async function loadBranchRates(tx: TenantTx, tenantId: string, branchId: string) {
  const scope = { tenantId, branchId };
  const oldestFirst: Prisma.IpdRoomRateOrderByWithRelationInput[] = [
    { effectiveFrom: 'asc' },
    { createdAt: 'asc' },
  ];
  const [roomRates, fees, categories] = await Promise.all([
    tx.ipdRoomRate.findMany({ where: scope, orderBy: oldestFirst }),
    tx.ipdDailyFeeRate.findMany({
      where: scope,
      orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }],
    }),
    tx.ipdRoomCategory.findMany({ where: scope, select: { id: true, name: true } }),
  ]);
  const rates: StayRates = { room: new Map(), nursing: [], dutyDoctor: [] };
  for (const r of roomRates) {
    const list: DatedAmount[] = rates.room.get(r.categoryId) ?? [];
    list.push({ effectiveFrom: day(r.effectiveFrom), paise: r.ratePaise });
    rates.room.set(r.categoryId, list);
  }
  for (const f of fees) {
    const effectiveFrom = day(f.effectiveFrom);
    rates.nursing.push({ effectiveFrom, paise: f.nursingPaise });
    rates.dutyDoctor.push({ effectiveFrom, paise: f.dutyDoctorPaise });
  }
  return { rates, names: new Map(categories.map((c) => [c.id, c.name])) };
}

/** What the daily charges of a stay should be now, from rates already read. Pure. */
export function dueFrom(
  admission: AdmissionStay,
  loaded: Awaited<ReturnType<typeof loadBranchRates>>,
  now: Date,
  zone: string,
): { lines: DueLine[]; describe: (line: DueLine) => string } {
  if (isOver(admission)) return { lines: [], describe: () => '' };
  const stay: Stay = {
    recordedAdmittedAt: admission.admittedAt,
    admittedAt: admission.correctedAdmittedAt ?? admission.admittedAt,
    // no discharge yet: only finished days count
    dischargedAt: null,
    insured: admission.isInsured,
    beds: admission.assignments.map((a) => ({
      id: a.id,
      categoryId: a.categoryId,
      from: a.fromAt,
      to: a.toAt,
    })),
  };
  return {
    lines: dueLines(stay, loaded.rates, now, zone),
    describe: (line) => (line.categoryId ? (loaded.names.get(line.categoryId) ?? '') : ''),
  };
}

/** What the daily charges should be now, and the name each new room line takes. */
export async function dueNow(
  tx: TenantTx,
  admission: AdmissionStay,
  now: Date,
  zone: string,
): Promise<{ lines: DueLine[]; describe: (line: DueLine) => string }> {
  if (isOver(admission)) return { lines: [], describe: () => '' };
  const loaded = await loadBranchRates(tx, admission.tenantId, admission.branchId);
  return dueFrom(admission, loaded, now, zone);
}

/**
 * What a run would reverse and post. A posted day is wrong only when the day, the kind or the room category is
 * no longer due: its amount is the one written then, so a later rate change (or renaming a category) never
 * reposts it.
 */
export function differences(
  due: { lines: DueLine[] },
  charges: readonly IpdCharge[],
  beds: readonly { id: string; categoryId: string }[],
): { reverse: IpdCharge[]; post: DueLine[] } {
  const wanted = new Map(due.lines.map((l) => [`${l.date}|${l.kind}`, l]));
  const categoryOf = new Map(beds.map((b) => [b.id, b.categoryId]));
  const reverse: IpdCharge[] = [];
  for (const charge of liveCharges(charges)) {
    if (charge.source !== 'DAILY') continue;
    const key = `${day(charge.chargeDate)}|${charge.kind}`;
    const line = wanted.get(key);
    const category = charge.bedAssignmentId
      ? (categoryOf.get(charge.bedAssignmentId) ?? null)
      : null;
    if (line && line.categoryId === category) {
      wanted.delete(key);
    } else {
      reverse.push(charge);
    }
  }
  return { reverse, post: [...wanted.values()] };
}

/** The row that takes one charge back, whole. */
export function reversalOf(
  charge: IpdCharge,
  actor: IpdActor,
  now: Date,
): Prisma.IpdChargeCreateManyInput {
  return {
    tenantId: charge.tenantId,
    branchId: charge.branchId,
    admissionId: charge.admissionId,
    entryType: 'REVERSAL',
    kind: charge.kind,
    source: charge.source,
    chargeDate: charge.chargeDate,
    quantity: charge.quantity,
    unitPricePaise: charge.unitPricePaise,
    amountPaise: charge.amountPaise,
    descriptionSnapshot: charge.descriptionSnapshot,
    bedAssignmentId: charge.bedAssignmentId,
    tallyEntryId: charge.tallyEntryId,
    reversesId: charge.id,
    reversedBySystem: charge.source === 'DAILY',
    revision: charge.revision,
    createdBy: actor.userId,
    createdAt: now,
  };
}

async function write(
  tx: TenantTx,
  actor: IpdActor,
  admission: AdmissionStay,
  rows: Prisma.IpdChargeCreateManyInput[],
  counts: { posted: number; reversed: number },
): Promise<void> {
  if (rows.length === 0) return;
  await tx.ipdCharge.createMany({ data: rows });
  // counts only: an audit line never holds an amount
  await tx.auditLog.create({
    data: {
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      branchId: actor.branchId,
      action: IPD_AUDIT.chargePost,
      entityType: 'ipd_admission',
      entityId: admission.id,
      entityLabel: admission.ipNumber,
      metadata: counts,
    },
  });
}

export async function bringUpToDate(
  tx: TenantTx,
  actor: IpdActor,
  admissionId: string,
  now: Date,
): Promise<{ posted: number; reversed: number }> {
  const admission = await lockAdmission(tx, actor, admissionId, now);
  if (isOver(admission)) return { posted: 0, reversed: 0 };
  const due = await dueNow(tx, admission, now, await hospitalZone(tx, actor.tenantId));
  const charges = await chargesOf(tx, actor.tenantId, admissionId);
  const { reverse, post } = differences(due, charges, admission.assignments);
  const revisions = new Map<string, number>();
  for (const c of charges) {
    if (c.source !== 'DAILY' || c.entryType !== 'CHARGE') continue;
    const key = `${day(c.chargeDate)}|${c.kind}`;
    revisions.set(key, Math.max(c.revision, revisions.get(key) ?? 0));
  }
  const rows: Prisma.IpdChargeCreateManyInput[] = [
    ...reverse.map((c) => reversalOf(c, actor, now)),
    ...post.map((line) => ({
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      admissionId,
      entryType: 'CHARGE' as const,
      kind: line.kind,
      source: 'DAILY' as const,
      chargeDate: asDate(line.date),
      quantity: 1,
      unitPricePaise: line.paise,
      amountPaise: line.paise,
      descriptionSnapshot: due.describe(line),
      bedAssignmentId: line.bedAssignmentId,
      revision: (revisions.get(`${line.date}|${line.kind}`) ?? 0) + 1,
      createdBy: actor.userId,
      createdAt: now,
    })),
  ];
  const counts = { posted: post.length, reversed: reverse.length };
  await write(tx, actor, admission, rows, counts);
  return counts;
}

/** A cancelled admission owes nothing for its days: every live daily charge is taken back. */
export async function reverseDailyCharges(
  tx: TenantTx,
  actor: IpdActor,
  admissionId: string,
  now: Date,
): Promise<void> {
  const admission = await readAdmission(tx, actor, admissionId);
  const charges = await chargesOf(tx, actor.tenantId, admissionId);
  const daily = liveCharges(charges).filter((c) => c.source === 'DAILY');
  await write(
    tx,
    actor,
    admission,
    daily.map((c) => reversalOf(c, actor, now)),
    { posted: 0, reversed: daily.length },
  );
}
