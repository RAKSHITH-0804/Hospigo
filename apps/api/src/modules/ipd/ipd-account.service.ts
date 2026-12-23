import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import type { IpdCharge, IpdDiscount, Prisma } from '../../generated/prisma';
import { ActivityService } from '../activity/activity.service';
import { localDate } from '../opd-prices/local-date';
import type { IpdActor } from './ipd-actor';
import {
  asDate,
  bringUpToDate,
  chargesOf,
  differences,
  dueNow,
  hospitalZone,
  isOver,
  liveCharges,
  lockAdmission,
  readAdmission,
  reversalOf,
  type AdmissionStay,
} from './ipd-bring-up-to-date';
import { conflict, invalid, isUniqueViolation, notFound } from './ipd-errors';
import { parseCharge, parseDiscount, parseReversal } from './ipd-money.rules';
import { IPD_AUDIT } from './ipd.config';

const discountsOf = (tx: TenantTx, tenantId: string, admissionId: string) =>
  tx.ipdDiscount.findMany({
    where: { tenantId, admissionId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

function liveDiscounts(rows: readonly IpdDiscount[]): IpdDiscount[] {
  const reversed = new Set(rows.map((r) => r.reversesId).filter(Boolean));
  return rows.filter((r) => r.entryType === 'DISCOUNT' && !reversed.has(r.id));
}

const sum = (rows: readonly { amountPaise: number }[]) =>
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
 * Anything on the account that stops an admission being cancelled: a standing discount, or a standing charge
 * a person or the tally made. System daily charges do not: the cancel takes them back.
 */
export async function assertCancellable(
  tx: TenantTx,
  tenantId: string,
  admissionId: string,
): Promise<void> {
  const discounts = await discountsOf(tx, tenantId, admissionId);
  if (liveDiscounts(discounts).length > 0) conflict('HAS_DISCOUNT');
  const charges = await chargesOf(tx, tenantId, admissionId);
  if (liveCharges(charges).some((c) => c.source !== 'DAILY')) conflict('HAS_CHARGES');
}

/** The money account of an admission: charges and discounts. No deposit and no bill yet. */
@Injectable()
export class IpdAccountService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly activity: ActivityService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async audit(
    tx: TenantTx,
    actor: IpdActor,
    action: string,
    admission: AdmissionStay,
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

  private async write<T>(fn: (tx: TenantTx) => Promise<T>): Promise<T> {
    try {
      return await this.tenantDb.withTenant(fn, { timeoutMs: 15_000 });
    } catch (error) {
      // the admission is locked, so only a key used on another admission can collide
      if (isUniqueViolation(error)) return conflict('REQUEST_KEY_REUSED');
      throw error;
    }
  }

  /** Lock the admission and refuse money on one that is over. */
  private async openAdmission(tx: TenantTx, actor: IpdActor, id: string): Promise<AdmissionStay> {
    const admission = await lockAdmission(tx, actor, id, this.clock.now());
    if (admission.status === 'CANCELLED') return conflict('ADMISSION_CANCELLED');
    if (isOver(admission)) return conflict('ADMISSION_CLOSED');
    return admission;
  }

  /** While the discounts are above the charges nothing but taking a discount back is allowed. */
  private async assertDiscountsCovered(tx: TenantTx, actor: IpdActor, admissionId: string) {
    const totals = await totalsOf(tx, actor.tenantId, admissionId);
    if (totals.discounts > totals.charges) conflict('DISCOUNT_ABOVE_CHARGES');
    return totals;
  }

  /** The same request again answers what it made; anything else finds it already reversed. */
  private replayedReversal(
    done: { id: string; idempotencyKey: string | null; reason: string | null },
    input: { idempotencyKey: string; reason: string },
  ) {
    if (done.idempotencyKey !== input.idempotencyKey) return conflict('ALREADY_REVERSED');
    return done.reason === input.reason ? { id: done.id } : conflict('REQUEST_KEY_REUSED');
  }

  /** The account as it stands, plus what the finished days would still add. Writes nothing. */
  async view(actor: IpdActor, id: string) {
    const now = this.clock.now();
    return this.tenantDb.withTenant(async (tx) => {
      const admission = await readAdmission(tx, actor, id);
      this.activity.label(admission.ipNumber);
      const zone = await hospitalZone(tx, actor.tenantId);
      const [charges, discounts, due] = await Promise.all([
        chargesOf(tx, actor.tenantId, id),
        discountsOf(tx, actor.tenantId, id),
        dueNow(tx, admission, now, zone),
      ]);
      const people = await tx.user.findMany({
        where: {
          tenantId: actor.tenantId,
          id: { in: [...charges.map((c) => c.createdBy), ...discounts.map((d) => d.approvedBy)] },
        },
        select: { id: true, displayName: true },
      });
      const names = new Map(people.map((p) => [p.id, p.displayName]));
      // a cancelled or discharged admission gets no more days
      const next = isOver(admission)
        ? { reverse: [], post: [] }
        : differences(due, charges, admission.assignments);
      const pending = [
        ...next.reverse.map((c) => ({
          date: c.chargeDate.toISOString().slice(0, 10),
          kind: c.kind as string,
          amountPaise: -c.amountPaise,
        })),
        ...next.post.map((l) => ({
          date: l.date,
          kind: l.kind as string,
          amountPaise: l.paise,
        })),
      ].sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
      const chargeUndo = new Map(charges.map((c) => [c.reversesId, c]));
      const discountUndo = new Map(discounts.map((d) => [d.reversesId, d]));
      const posted = sum(liveCharges(charges));
      const pendingPaise = sum(pending);
      const discount = sum(liveDiscounts(discounts));
      const undone = (
        row: IpdCharge | IpdDiscount | undefined,
        by: string | undefined,
        bySystem: boolean,
      ) =>
        row
          ? { at: row.createdAt, by: names.get(by ?? '') ?? '', reason: row.reason, bySystem }
          : null;
      return {
        open: !isOver(admission),
        admittedOn: localDate(admission.correctedAdmittedAt ?? admission.admittedAt, zone),
        today: localDate(now, zone),
        postedPaise: posted,
        pendingPaise,
        chargesPaise: posted + pendingPaise,
        discountPaise: discount,
        balancePaise: posted + pendingPaise - discount,
        discountAboveCharges: discount > posted,
        pending,
        charges: charges
          .filter((c) => c.entryType === 'CHARGE')
          .map((c) => {
            const undo = chargeUndo.get(c.id);
            return {
              id: c.id,
              kind: c.kind,
              source: c.source,
              date: c.chargeDate.toISOString().slice(0, 10),
              description: c.descriptionSnapshot,
              quantity: c.quantity,
              unitPricePaise: c.unitPricePaise,
              amountPaise: c.amountPaise,
              reversed: undone(undo, undo?.createdBy, undo?.reversedBySystem ?? false),
            };
          }),
        discounts: discounts
          .filter((d) => d.entryType === 'DISCOUNT')
          .map((d) => {
            const undo = discountUndo.get(d.id);
            return {
              id: d.id,
              amountPaise: d.amountPaise,
              reason: d.reason,
              at: d.createdAt,
              by: names.get(d.approvedBy) ?? '',
              reversed: undone(undo, undo?.approvedBy, false),
            };
          }),
      };
    });
  }

  async refresh(actor: IpdActor, id: string) {
    const now = this.clock.now();
    return this.write(async (tx) => {
      await this.openAdmission(tx, actor, id);
      return bringUpToDate(tx, actor, id, now);
    });
  }

  async addCharge(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const input = parseCharge(body);
    return this.write(async (tx) => {
      const admission = await this.openAdmission(tx, actor, id);
      const again = await tx.ipdCharge.findFirst({
        where: { tenantId: actor.tenantId, idempotencyKey: input.idempotencyKey },
      });
      if (again) {
        const same =
          again.admissionId === id &&
          again.entryType === 'CHARGE' &&
          again.chargeDate.toISOString().slice(0, 10) === input.date &&
          again.descriptionSnapshot === input.description &&
          again.quantity === input.quantity &&
          again.unitPricePaise === input.unitPricePaise;
        return same ? { id: again.id } : conflict('REQUEST_KEY_REUSED');
      }
      await this.assertDiscountsCovered(tx, actor, id);
      const zone = await hospitalZone(tx, actor.tenantId);
      if (input.date > localDate(now, zone)) return invalid('date', 'DATE_IN_FUTURE');
      const admitted = localDate(admission.correctedAdmittedAt ?? admission.admittedAt, zone);
      if (input.date < admitted) return invalid('date', 'BEFORE_ADMISSION');
      const row = await tx.ipdCharge.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          admissionId: id,
          entryType: 'CHARGE',
          kind: 'OTHER',
          source: 'MANUAL',
          chargeDate: asDate(input.date),
          quantity: input.quantity,
          unitPricePaise: input.unitPricePaise,
          amountPaise: input.amountPaise,
          descriptionSnapshot: input.description,
          idempotencyKey: input.idempotencyKey,
          createdBy: actor.userId,
          createdAt: now,
        },
      });
      await this.audit(tx, actor, IPD_AUDIT.chargeCreate, admission);
      return { id: row.id };
    });
  }

  async reverseCharge(actor: IpdActor, chargeId: string, body: unknown) {
    const now = this.clock.now();
    const input = parseReversal(body);
    return this.write(async (tx) => {
      const where = { id: chargeId, tenantId: actor.tenantId, branchId: actor.branchId };
      const found = await tx.ipdCharge.findFirst({ where: { ...where, entryType: 'CHARGE' } });
      if (!found) return notFound();
      const admission = await this.openAdmission(tx, actor, found.admissionId);
      this.activity.label(admission.ipNumber);
      const done = await tx.ipdCharge.findFirst({
        where: { tenantId: actor.tenantId, reversesId: chargeId },
      });
      if (done) {
        return this.replayedReversal(done, input);
      }
      if (found.source === 'DAILY') return conflict('DAILY_CHARGE');
      const totals = await this.assertDiscountsCovered(tx, actor, found.admissionId);
      if (totals.charges - found.amountPaise < totals.discounts) {
        return conflict('DISCOUNT_ABOVE_CHARGES');
      }
      const row = await tx.ipdCharge.create({
        data: {
          ...reversalOf(found, actor, now),
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
        },
      });
      await this.audit(tx, actor, IPD_AUDIT.chargeReverse, admission);
      return { id: row.id };
    });
  }

  async addDiscount(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const input = parseDiscount(body);
    return this.write(async (tx) => {
      const admission = await this.openAdmission(tx, actor, id);
      const again = await tx.ipdDiscount.findFirst({
        where: { tenantId: actor.tenantId, idempotencyKey: input.idempotencyKey },
      });
      if (again) {
        const same =
          again.admissionId === id &&
          again.entryType === 'DISCOUNT' &&
          again.amountPaise === input.amountPaise &&
          again.reason === input.reason;
        return same ? { id: again.id } : conflict('REQUEST_KEY_REUSED');
      }
      // a discount is judged against the charges as they are now
      await bringUpToDate(tx, actor, id, now);
      const totals = await totalsOf(tx, actor.tenantId, id);
      if (totals.discounts + input.amountPaise > totals.charges) {
        return conflict('DISCOUNT_ABOVE_CHARGES');
      }
      const row = await tx.ipdDiscount.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          admissionId: id,
          entryType: 'DISCOUNT',
          amountPaise: input.amountPaise,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
          approvedBy: actor.userId,
          createdAt: now,
        },
      });
      await this.audit(tx, actor, IPD_AUDIT.discountCreate, admission);
      return { id: row.id };
    });
  }

  async reverseDiscount(actor: IpdActor, discountId: string, body: unknown) {
    const now = this.clock.now();
    const input = parseReversal(body);
    return this.write(async (tx) => {
      const found = await tx.ipdDiscount.findFirst({
        where: {
          id: discountId,
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          entryType: 'DISCOUNT',
        },
      });
      if (!found) return notFound();
      const admission = await this.openAdmission(tx, actor, found.admissionId);
      this.activity.label(admission.ipNumber);
      const done = await tx.ipdDiscount.findFirst({
        where: { tenantId: actor.tenantId, reversesId: discountId },
      });
      if (done) {
        return this.replayedReversal(done, input);
      }
      const row = await tx.ipdDiscount.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          admissionId: found.admissionId,
          entryType: 'REVERSAL',
          amountPaise: found.amountPaise,
          reason: input.reason,
          reversesId: found.id,
          idempotencyKey: input.idempotencyKey,
          approvedBy: actor.userId,
          createdAt: now,
        },
      });
      await this.audit(tx, actor, IPD_AUDIT.discountReverse, admission);
      return { id: row.id };
    });
  }
}
