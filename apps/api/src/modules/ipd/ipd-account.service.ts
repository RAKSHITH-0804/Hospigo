import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import type { IpdCharge, IpdDiscount } from '../../generated/prisma';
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
  readAdmission,
  reversalOf,
} from './ipd-bring-up-to-date';
import { conflict, invalid, notFound } from './ipd-errors';
import { parseCharge, parseDiscount, parseReversal } from './ipd-money.rules';
import {
  assertDiscountsCovered,
  auditAdmission,
  discountsOf,
  liveDiscounts,
  moneyWrite,
  openAdmission,
  sum,
  totalsOf,
  depositTotals,
} from './ipd-money.shared';
import { aloneRule } from './ipd-refund-alone';
import { signableOf } from './ipd-tally-state';
import { DOCTOR_NAMES, doctorNameOf, visitingSigners } from './ipd-doctors';
import { alertAmount, reachesAlert } from './ipd-alert';
import { IPD_AUDIT, IPD_MODULE, IPD_PERMISSIONS } from './ipd.config';

/**
 * Anything on the account that stops an admission being cancelled: deposit money still held, a standing
 * discount, or a standing charge a person or the tally made. System daily charges do not: the cancel takes them
 * back. A deposit that was refunded in full does not stop it. The caller holds the admission's lock, so a
 * deposit taken at the same moment waits and then finds the admission cancelled. The database holds the
 * deposit rule too (ipd_admissions_guard_cancel), for a write that does not come through here.
 */
export async function assertCancellable(
  tx: TenantTx,
  tenantId: string,
  admissionId: string,
): Promise<void> {
  if ((await depositTotals(tx, tenantId, admissionId)).heldPaise > 0) conflict('HAS_DEPOSIT');
  const discounts = await discountsOf(tx, tenantId, admissionId);
  if (liveDiscounts(discounts).length > 0) conflict('HAS_DISCOUNT');
  // a test or scan still ordered (also a free one, which has no charge): cancel the orders first. A finished
  // scan is never cancelled, so it keeps the admission, with or without a work item
  const ordered = await tx.ipdOrder.count({
    where: {
      tenantId,
      admissionId,
      OR: [
        { status: 'ORDERED' },
        { status: 'DONE', order: { is: { chargeItem: { is: { category: 'RADIOLOGY' } } } } },
      ],
    },
  });
  if (ordered > 0) conflict('HAS_ORDERS');
  const charges = await chargesOf(tx, tenantId, admissionId);
  if (liveCharges(charges).some((c) => c.source !== 'DAILY')) conflict('HAS_CHARGES');
}

/** The money account of an admission: charges, discounts and deposits. No bill yet. */
@Injectable()
export class IpdAccountService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly activity: ActivityService,
    private readonly access: AccessService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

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
    // asked before the transaction: it reads the person's rights on its own
    const approves = await this.access.can(
      IPD_PERMISSIONS.refundsApprove,
      actor.branchId,
      IPD_MODULE,
    );
    return this.tenantDb.withTenant(async (tx) => {
      const admission = await readAdmission(tx, actor, id);
      this.activity.label(admission.ipNumber);
      const zone = await hospitalZone(tx, actor.tenantId);
      const unsigned = await tx.ipdTallyEntry.findMany({
        where: { tenantId: actor.tenantId, admissionId: id, signatures: { none: {} } },
        include: {
          chargeItem: { select: { name: true } },
          ...DOCTOR_NAMES,
        },
        orderBy: [{ tallyDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      });
      // shown on the pending bill as "not signed, not counted"
      const waiting = await signableOf(tx, actor.tenantId, unsigned);
      const signers = await visitingSigners(
        tx,
        actor,
        waiting.flatMap((e) => e.visitingDoctorId ?? []),
      );
      const [charges, discounts, due, payments, refunds, requests] = await Promise.all([
        chargesOf(tx, actor.tenantId, id),
        discountsOf(tx, actor.tenantId, id),
        dueNow(tx, admission, now, zone),
        tx.payment.findMany({
          where: { tenantId: actor.tenantId, admissionId: id },
          include: {
            receipt: { select: { id: true, receiptNumber: true } },
            paymentMode: { select: { name: true } },
            receiver: { select: { displayName: true } },
          },
          orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
        }),
        tx.refund.findMany({
          where: { tenantId: actor.tenantId, admissionId: id },
          include: {
            paymentMode: { select: { name: true } },
            refunder: { select: { displayName: true } },
          },
          orderBy: [{ refundedAt: 'asc' }, { id: 'asc' }],
        }),
        tx.refundRequest.findMany({
          where: { tenantId: actor.tenantId, admissionId: id },
          include: {
            requester: { select: { displayName: true } },
            decider: { select: { displayName: true } },
          },
          orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
        }),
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
      const billAlertPaise = await alertAmount(tx, actor);
      const pendingPaise = sum(pending);
      const discount = sum(liveDiscounts(discounts));
      const depositPaise = sum(payments);
      const refundedPaise = sum(refunds);
      const heldPaise = depositPaise - refundedPaise;
      const asked = sum(requests.filter((r) => r.status === 'REQUESTED'));
      // for the "Refund now" button: only a Super Admin or an Admin gets it
      const alone = approves ? await aloneRule(tx, actor, id) : null;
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
        /** The billing type in force now. */
        insured: admission.isInsured,
        admittedOn: localDate(admission.correctedAdmittedAt ?? admission.admittedAt, zone),
        today: localDate(now, zone),
        postedPaise: posted,
        pendingPaise,
        chargesPaise: posted + pendingPaise,
        discountPaise: discount,
        balancePaise: posted + pendingPaise - discount,
        discountAboveCharges: discount > posted,
        /** The amount the branch is alerted at (0: none), and whether this account has reached it. */
        billAlertPaise,
        billAlert: reachesAlert(posted + pendingPaise - discount, billAlertPaise),
        depositPaise,
        refundedPaise,
        depositHeldPaise: heldPaise,
        // negative: the deposit held is more than the balance
        toPayPaise: posted + pendingPaise - discount - heldPaise,
        deposits: payments.map((p) => ({
          id: p.receipt.id,
          receiptNumber: p.receipt.receiptNumber,
          amountPaise: p.amountPaise,
          mode: p.paymentMode.name,
          referenceNo: p.referenceNo,
          at: p.paidAt,
          by: p.receiver.displayName,
        })),
        unsigned: waiting.map((e) => ({
          id: e.id,
          date: e.tallyDate.toISOString().slice(0, 10),
          kind: e.kind,
          itemName: e.chargeItem?.name ?? null,
          doctorName: doctorNameOf(e),
          // an outside doctor with no working login: nobody can sign this, so it stays off the bill
          ...(e.visitingDoctorId && !signers.has(e.visitingDoctorId) ? { cannotSign: true } : {}),
          quantity: e.quantity,
          reversal: e.reversesId !== null,
        })),
        // what a new refund request may still ask for
        refundablePaise: Math.max(heldPaise - asked, 0),
        ...(alone
          ? {
              refundAlone: {
                limitPaise: alone.limitPaise,
                /** What may be refunded by this person, right now, with no second approval. */
                maxPaise: Math.min(
                  Math.max(heldPaise - asked, 0),
                  alone.leftPaise ?? Number.MAX_SAFE_INTEGER,
                ),
                /** Asked for and not decided: that money stays held until another person decides. */
                waitingPaise: asked,
              },
            }
          : {}),
        refunds: refunds.map((r) => ({
          id: r.id,
          amountPaise: r.amountPaise,
          mode: r.paymentMode.name,
          at: r.refundedAt,
          by: r.refunder.displayName,
        })),
        refundRequests: requests.map((r) => ({
          id: r.id,
          amountPaise: r.amountPaise,
          reason: r.reason,
          status: r.status,
          at: r.requestedAt,
          by: r.requester.displayName,
          decidedAt: r.decidedAt,
          decidedBy: r.decider?.displayName ?? null,
          decisionNote: r.decisionNote,
          refundNumber: r.refundNumber,
          direct: r.direct,
        })),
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
    return moneyWrite(this.tenantDb, async (tx) => {
      await openAdmission(tx, actor, id, now);
      return bringUpToDate(tx, actor, id, now);
    });
  }

  async addCharge(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const input = parseCharge(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const admission = await openAdmission(tx, actor, id, now);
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
      await assertDiscountsCovered(tx, actor.tenantId, id);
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
      await auditAdmission(tx, actor, IPD_AUDIT.chargeCreate, admission);
      return { id: row.id };
    });
  }

  async reverseCharge(actor: IpdActor, chargeId: string, body: unknown) {
    const now = this.clock.now();
    const input = parseReversal(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const where = { id: chargeId, tenantId: actor.tenantId, branchId: actor.branchId };
      const found = await tx.ipdCharge.findFirst({ where: { ...where, entryType: 'CHARGE' } });
      if (!found) return notFound();
      const admission = await openAdmission(tx, actor, found.admissionId, now);
      this.activity.label(admission.ipNumber);
      const done = await tx.ipdCharge.findFirst({
        where: { tenantId: actor.tenantId, reversesId: chargeId },
      });
      if (done) {
        return this.replayedReversal(done, input);
      }
      if (found.source === 'DAILY') return conflict('DAILY_CHARGE');
      // a tally charge goes back only through a reversal entry the doctor signs
      if (found.source === 'TALLY') return conflict('TALLY_CHARGE');
      // an order's charge goes back only when the order is cancelled or not done
      if (found.source === 'ORDER') return conflict('ORDER_CHARGE');
      const totals = await assertDiscountsCovered(tx, actor.tenantId, found.admissionId);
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
      await auditAdmission(tx, actor, IPD_AUDIT.chargeReverse, admission);
      return { id: row.id };
    });
  }

  async addDiscount(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const input = parseDiscount(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const admission = await openAdmission(tx, actor, id, now);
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
      await auditAdmission(tx, actor, IPD_AUDIT.discountCreate, admission);
      return { id: row.id };
    });
  }

  async reverseDiscount(actor: IpdActor, discountId: string, body: unknown) {
    const now = this.clock.now();
    const input = parseReversal(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const found = await tx.ipdDiscount.findFirst({
        where: {
          id: discountId,
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          entryType: 'DISCOUNT',
        },
      });
      if (!found) return notFound();
      const admission = await openAdmission(tx, actor, found.admissionId, now);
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
      await auditAdmission(tx, actor, IPD_AUDIT.discountReverse, admission);
      return { id: row.id };
    });
  }
}
