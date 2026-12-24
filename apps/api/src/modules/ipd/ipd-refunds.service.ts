import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import type { Prisma } from '../../generated/prisma';
import { ActivityService } from '../activity/activity.service';
import { NumberSeriesService } from '../numbering/number-series.service';
import { localDate, startOfLocalDay } from '../opd-prices/local-date';
import type { IpdActor } from './ipd-actor';
import { hospitalZone, lockAdmission, readAdmission } from './ipd-bring-up-to-date';
import { addDays } from './ipd-day-count';
import { conflict, ipdError, IpdErrorCode, notFound } from './ipd-errors';
import {
  parseAmountQuery,
  parseApproval,
  parseDirectRefund,
  parseRefundRequest,
  parseRejection,
} from './ipd-money.rules';
import {
  assertDiscountsCovered,
  auditAdmission,
  depositTotals,
  moneyWrite,
} from './ipd-money.shared';
import { aloneRule } from './ipd-refund-alone';
import { IPD_AUDIT } from './ipd.config';

/** How many waiting and recently decided requests one screen shows. */
const SHOWN = 100;
/** "Decided in the last 7 days": today and the six days before it. */
const DECIDED_DAYS = 7;

const INCLUDE = {
  requester: { select: { displayName: true } },
  decider: { select: { displayName: true } },
  admission: { select: { id: true, ipNumber: true, patient: { select: { name: true } } } },
} satisfies Prisma.RefundRequestInclude;

/** One part of a refund: money going back the way it came in. */
export type RefundLine = {
  paymentId: string;
  modeId: string;
  modeCode: string;
  modeName: string;
  requiresReference: boolean;
  amountPaise: number;
};

type PaidIn = {
  id: string;
  paymentModeId: string;
  amountPaise: number;
  paymentMode: { code: string; name: string; requiresReference: boolean };
};

/**
 * How an amount goes back: from the latest deposit first, each part in that payment's own mode, never more than
 * the payment still holds. Null when the deposits do not hold that much.
 */
export function refundLines(
  paidLatestFirst: readonly PaidIn[],
  returned: ReadonlyMap<string, number>,
  amountPaise: number,
): RefundLine[] | null {
  const lines: RefundLine[] = [];
  let left = amountPaise;
  for (const p of paidLatestFirst) {
    if (left === 0) break;
    const available = p.amountPaise - (returned.get(p.id) ?? 0);
    if (available <= 0) continue;
    const take = Math.min(available, left);
    lines.push({
      paymentId: p.id,
      modeId: p.paymentModeId,
      modeCode: p.paymentMode.code,
      modeName: p.paymentMode.name,
      requiresReference: p.paymentMode.requiresReference,
      amountPaise: take,
    });
    left -= take;
  }
  return left === 0 ? lines : null;
}

/** The refund by payment mode: what the screen shows, and what an approval repeats. */
export function byMode(lines: readonly RefundLine[]) {
  const modes = new Map<
    string,
    { modeCode: string; modeName: string; requiresReference: boolean; amountPaise: number }
  >();
  for (const l of lines) {
    const seen = modes.get(l.modeCode);
    if (seen) {
      seen.amountPaise += l.amountPaise;
    } else {
      const { modeCode, modeName, requiresReference, amountPaise } = l;
      modes.set(modeCode, { modeCode, modeName, requiresReference, amountPaise });
    }
  }
  return [...modes.values()];
}

/**
 * The money is handed back the way the person saw it, with a reference for each mode that needs one: a deposit
 * or another refund since then can change which payment it comes from, and the books must not say cash for a
 * card refund.
 */
function assertShownSplit(
  lines: readonly RefundLine[],
  input: { lines: ReadonlyMap<string, number>; references: ReadonlyMap<string, string> },
): void {
  const shown = byMode(lines);
  if (
    shown.length !== input.lines.size ||
    shown.some((l) => input.lines.get(l.modeCode) !== l.amountPaise)
  ) {
    conflict('REFUND_PLAN_CHANGED');
  }
  for (const code of input.references.keys()) {
    if (!input.lines.has(code)) {
      throw ipdError(400, IpdErrorCode.INVALID, { field: 'references', reason: 'CHOICE_INVALID' });
    }
  }
  for (const line of lines) {
    if (line.requiresReference && !input.references.get(line.modeCode)) {
      throw ipdError(400, IpdErrorCode.INVALID, {
        field: 'references',
        reason: 'REFERENCE_REQUIRED',
        paymentModeCode: line.modeCode,
      });
    }
  }
}

/** One refund row for each part, written by the person who approved the request. */
async function payBack(
  tx: TenantTx,
  actor: IpdActor,
  request: { id: string; admissionId: string },
  lines: readonly RefundLine[],
  references: ReadonlyMap<string, string>,
): Promise<void> {
  for (const line of lines) {
    await tx.refund.create({
      data: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        admissionId: request.admissionId,
        requestId: request.id,
        paymentId: line.paymentId,
        paymentModeId: line.modeId,
        amountPaise: line.amountPaise,
        referenceNo: references.get(line.modeCode) ?? null,
        refundedBy: actor.userId,
      },
    });
  }
}

/** The deposit payments of admissions, latest first, and what each has already given back. */
async function paidAndReturned(tx: TenantTx, tenantId: string, admissionIds: string[]) {
  const [payments, refunds] = await Promise.all([
    tx.payment.findMany({
      where: { tenantId, admissionId: { in: admissionIds } },
      orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
      include: { paymentMode: { select: { code: true, name: true, requiresReference: true } } },
    }),
    tx.refund.groupBy({
      by: ['paymentId'],
      where: { tenantId, admissionId: { in: admissionIds } },
      _sum: { amountPaise: true },
    }),
  ]);
  return {
    payments,
    returned: new Map(refunds.map((r) => [r.paymentId, r._sum.amountPaise ?? 0])),
  };
}

/** What open requests of an admission already ask for. */
export async function openRequested(
  tx: TenantTx,
  tenantId: string,
  admissionId: string,
): Promise<number> {
  const open = await tx.refundRequest.aggregate({
    where: { tenantId, admissionId, status: 'REQUESTED' },
    _sum: { amountPaise: true },
  });
  return open._sum.amountPaise ?? 0;
}

/**
 * Giving deposit money back: a person asks, another one approves or declines. An Admin may also refund alone,
 * in one step, marked on the request for ever. The database holds the same limits for both.
 */
@Injectable()
export class IpdRefundsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly activity: ActivityService,
    private readonly numbering: NumberSeriesService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async request(actor: IpdActor, admissionId: string, body: unknown) {
    const now = this.clock.now();
    const input = parseRefundRequest(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const admission = await lockAdmission(tx, actor, admissionId, now);
      this.activity.label(admission.ipNumber);
      const again = await tx.refundRequest.findFirst({
        where: { tenantId: actor.tenantId, idempotencyKey: input.idempotencyKey },
      });
      if (again) {
        const same =
          !again.direct &&
          again.admissionId === admissionId &&
          again.amountPaise === input.amountPaise &&
          again.reason === input.reason;
        return same ? { id: again.id } : conflict('REQUEST_KEY_REUSED');
      }
      // money can come back after a discharge; a cancelled admission holds none
      if (admission.status === 'CANCELLED') return conflict('ADMISSION_CANCELLED');
      await assertDiscountsCovered(tx, actor.tenantId, admissionId);
      const { heldPaise } = await depositTotals(tx, actor.tenantId, admissionId);
      const pendingPaise = await openRequested(tx, actor.tenantId, admissionId);
      if (input.amountPaise > heldPaise - pendingPaise) {
        throw ipdError(409, IpdErrorCode.CONFLICT, {
          reason: 'REFUND_ABOVE_REFUNDABLE',
          refundablePaise: heldPaise,
          pendingPaise,
        });
      }
      const row = await tx.refundRequest.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          admissionId,
          requestType: 'REFUND',
          amountPaise: input.amountPaise,
          reason: input.reason,
          requestedBy: actor.userId,
          requestedAt: now,
          idempotencyKey: input.idempotencyKey,
        },
      });
      await auditAdmission(tx, actor, IPD_AUDIT.refundRequestCreate, admission);
      return { id: row.id };
    });
  }

  /** The approvals screen: what waits, what was decided lately, and the counts of this month. */
  async list(actor: IpdActor) {
    const now = this.clock.now();
    return this.tenantDb.withTenant(async (tx) => {
      const zone = await hospitalZone(tx, actor.tenantId);
      const today = localDate(now, zone);
      const monthStart = startOfLocalDay(`${today.slice(0, 7)}-01`, zone);
      const weekStart = startOfLocalDay(addDays(today, 1 - DECIDED_DAYS), zone);
      const scope = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        admissionId: { not: null },
      } satisfies Prisma.RefundRequestWhereInput;
      const [waiting, decided, waitingCount, approved, rejected] = await Promise.all([
        tx.refundRequest.findMany({
          where: { ...scope, status: 'REQUESTED' },
          include: INCLUDE,
          orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
          take: SHOWN,
        }),
        tx.refundRequest.findMany({
          where: { ...scope, status: { not: 'REQUESTED' }, decidedAt: { gte: weekStart } },
          include: INCLUDE,
          orderBy: [{ decidedAt: 'desc' }, { id: 'desc' }],
          // one more than is shown, to say that there are more
          take: SHOWN + 1,
        }),
        tx.refundRequest.count({ where: { ...scope, status: 'REQUESTED' } }),
        tx.refundRequest.count({
          where: { ...scope, status: 'APPROVED', decidedAt: { gte: monthStart } },
        }),
        tx.refundRequest.count({
          where: { ...scope, status: 'REJECTED', decidedAt: { gte: monthStart } },
        }),
      ]);
      const ids = [...new Set(waiting.map((r) => r.admissionId!))];
      const { payments, returned } = await paidAndReturned(tx, actor.tenantId, ids);
      const row = (r: (typeof waiting)[number]) => ({
        id: r.id,
        admissionId: r.admission!.id,
        ipNumber: r.admission!.ipNumber,
        patientName: r.admission!.patient.name,
        amountPaise: r.amountPaise,
        reason: r.reason,
        status: r.status,
        requestedAt: r.requestedAt,
        requestedBy: r.requester.displayName,
        decidedAt: r.decidedAt,
        decidedBy: r.decider?.displayName ?? null,
        decisionNote: r.decisionNote,
        refundNumber: r.refundNumber,
        /** Refunded by one person, with no second approval. */
        direct: r.direct,
      });
      return {
        counts: { waiting: waitingCount, approvedThisMonth: approved, rejectedThisMonth: rejected },
        waiting: waiting.map((r) => {
          const own = payments.filter((p) => p.admissionId === r.admissionId);
          return {
            ...row(r),
            /** Asked for by the caller, who therefore cannot decide it. */
            mine: r.requestedBy === actor.userId,
            depositPaise: own.reduce((total, p) => total + p.amountPaise, 0),
            // how it would go back if approved now; empty when the deposits no longer hold it
            lines: byMode(refundLines(own, returned, r.amountPaise) ?? []),
          };
        }),
        decided: decided.slice(0, SHOWN).map(row),
        ...(decided.length > SHOWN ? { moreDecided: true } : {}),
      };
    });
  }

  async approve(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const input = parseApproval(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const { request, admission } = await this.locked(tx, actor, id, now);
      if (request.status !== 'REQUESTED') {
        // the same person pressing Approve again gets the same answer
        if (request.status === 'APPROVED' && request.decidedBy === actor.userId) return { id };
        return conflict('ALREADY_DECIDED');
      }
      if (request.requestedBy === actor.userId) return conflict('OWN_REQUEST');
      await assertDiscountsCovered(tx, actor.tenantId, admission.id);
      const { payments, returned } = await paidAndReturned(tx, actor.tenantId, [admission.id]);
      const lines = refundLines(payments, returned, request.amountPaise);
      if (!lines) return conflict('REFUND_ABOVE_REFUNDABLE');
      assertShownSplit(lines, input);
      const refundNumber = await this.refundNumber(tx, actor.tenantId, now);
      const moved = await tx.refundRequest.updateMany({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId, status: 'REQUESTED' },
        data: {
          status: 'APPROVED',
          decidedBy: actor.userId,
          decidedAt: now,
          decisionNote: input.note,
          refundNumber,
        },
      });
      if (moved.count !== 1) return conflict('ALREADY_DECIDED');
      await payBack(tx, actor, { id, admissionId: admission.id }, lines, input.references);
      await auditAdmission(tx, actor, IPD_AUDIT.refundApprove, admission);
      return { id };
    });
  }

  /** How a one-person refund of this amount would go back, with the same checks as making it. Writes nothing. */
  async split(actor: IpdActor, admissionId: string, amount: unknown) {
    const amountPaise = parseAmountQuery(amount);
    return this.tenantDb.withTenant(async (tx) => {
      const admission = await readAdmission(tx, actor, admissionId);
      this.activity.label(admission.ipNumber);
      const rule = await this.mayRefundAlone(tx, actor, admissionId);
      const lines = await this.aloneLines(tx, actor, admission, amountPaise, rule.leftPaise);
      return { amountPaise, lines: byMode(lines) };
    });
  }

  /**
   * A refund by one person: asked, approved and paid back in one transaction. The request key makes a second
   * press answer the first refund and pay nothing.
   */
  async refundNow(actor: IpdActor, admissionId: string, body: unknown) {
    const now = this.clock.now();
    const input = parseDirectRefund(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const admission = await lockAdmission(tx, actor, admissionId, now);
      this.activity.label(admission.ipNumber);
      const rule = await this.mayRefundAlone(tx, actor, admissionId);
      const again = await tx.refundRequest.findFirst({
        where: { tenantId: actor.tenantId, idempotencyKey: input.idempotencyKey },
      });
      if (again) {
        const same =
          again.direct &&
          again.requestedBy === actor.userId &&
          again.admissionId === admissionId &&
          again.amountPaise === input.amountPaise &&
          again.reason === input.reason;
        return same ? { id: again.id } : conflict('REQUEST_KEY_REUSED');
      }
      const lines = await this.aloneLines(tx, actor, admission, input.amountPaise, rule.leftPaise);
      assertShownSplit(lines, input);
      const refundNumber = await this.refundNumber(tx, actor.tenantId, now);
      const { id } = await tx.refundRequest.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          admissionId,
          requestType: 'REFUND',
          amountPaise: input.amountPaise,
          reason: input.reason,
          requestedBy: actor.userId,
          requestedAt: now,
          idempotencyKey: input.idempotencyKey,
          direct: true,
        },
      });
      await tx.refundRequest.update({
        where: { id },
        data: { status: 'APPROVED', decidedBy: actor.userId, decidedAt: now, refundNumber },
      });
      await payBack(tx, actor, { id, admissionId }, lines, input.references);
      await auditAdmission(tx, actor, IPD_AUDIT.refundDirect, admission);
      return { id };
    });
  }

  /** 403 unless the permission comes from a ready-made Super Admin or Admin role of this branch. */
  private async mayRefundAlone(tx: TenantTx, actor: IpdActor, admissionId: string) {
    const rule = await aloneRule(tx, actor, admissionId);
    if (!rule) throw new ForbiddenException();
    return rule;
  }

  /**
   * The same checks as asking and approving, plus the branch's amount: a waiting request keeps its money until
   * another person decides it.
   */
  private async aloneLines(
    tx: TenantTx,
    actor: IpdActor,
    admission: { id: string; status: string },
    amountPaise: number,
    leftPaise: number | null,
  ): Promise<RefundLine[]> {
    if (admission.status === 'CANCELLED') return conflict('ADMISSION_CANCELLED');
    await assertDiscountsCovered(tx, actor.tenantId, admission.id);
    const { heldPaise } = await depositTotals(tx, actor.tenantId, admission.id);
    const pendingPaise = await openRequested(tx, actor.tenantId, admission.id);
    if (amountPaise > heldPaise - pendingPaise) {
      throw ipdError(409, IpdErrorCode.CONFLICT, {
        reason: 'REFUND_ABOVE_REFUNDABLE',
        refundablePaise: heldPaise,
        pendingPaise,
      });
    }
    if (leftPaise !== null && amountPaise > leftPaise) {
      throw ipdError(409, IpdErrorCode.CONFLICT, {
        reason: 'REFUND_ABOVE_ALONE_LIMIT',
        leftPaise,
      });
    }
    const { payments, returned } = await paidAndReturned(tx, actor.tenantId, [admission.id]);
    return refundLines(payments, returned, amountPaise) ?? conflict('REFUND_ABOVE_REFUNDABLE');
  }

  async reject(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const input = parseRejection(body);
    return moneyWrite(this.tenantDb, async (tx) => {
      const { request, admission } = await this.locked(tx, actor, id, now);
      if (request.status !== 'REQUESTED') {
        if (request.status === 'REJECTED' && request.decidedBy === actor.userId) return { id };
        return conflict('ALREADY_DECIDED');
      }
      if (request.requestedBy === actor.userId) return conflict('OWN_REQUEST');
      const moved = await tx.refundRequest.updateMany({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId, status: 'REQUESTED' },
        data: {
          status: 'REJECTED',
          decidedBy: actor.userId,
          decidedAt: now,
          decisionNote: input.note,
        },
      });
      if (moved.count !== 1) return conflict('ALREADY_DECIDED');
      await auditAdmission(tx, actor, IPD_AUDIT.refundReject, admission);
      return { id };
    });
  }

  /**
   * A deposit refund request of this branch, with its admission locked, read again under the lock so that a
   * decision made at the same moment is seen. A request of a bill (OPD) is not found here.
   */
  private async locked(tx: TenantTx, actor: IpdActor, id: string, now: Date) {
    const where = {
      id,
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      admissionId: { not: null },
    } satisfies Prisma.RefundRequestWhereInput;
    const found = await tx.refundRequest.findFirst({ where, select: { admissionId: true } });
    if (!found?.admissionId) return notFound();
    await lockAdmission(tx, actor, found.admissionId, now);
    const [admission, request] = await Promise.all([
      readAdmission(tx, actor, found.admissionId),
      tx.refundRequest.findFirstOrThrow({ where }),
    ]);
    this.activity.label(admission.ipNumber);
    return { admission, request };
  }

  private async refundNumber(tx: TenantTx, tenantId: string, now: Date): Promise<string> {
    try {
      const number = await this.numbering.allocate({ tenantId, series: 'REFUND', tx, now });
      return number.formatted;
    } catch (error) {
      if (error instanceof Error && /^No number_series_settings/.test(error.message)) {
        return conflict('NUMBER_SERIES_NOT_CONFIGURED');
      }
      throw error;
    }
  }
}
