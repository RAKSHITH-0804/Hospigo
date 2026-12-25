/**
 * Asking to cancel an admission (docs/ipd/approvals-plan.md, step 2): who may admit asks, who may cancel decides.
 * Approving runs the very cancel an Admin does in one step, in one transaction, under the admission's lock; the
 * database holds the rules of the request itself (20261231160000). Nothing else is blocked while one waits.
 */
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { Prisma } from '../../generated/prisma';
import { AccessService } from '../access/access.service';
import { ActivityService } from '../activity/activity.service';
import { OPD_SETTINGS_DEFAULTS } from '../opd-masters/opd-settings.defaults';
import { localDate, startOfLocalDay } from '../opd-prices/local-date';
import { assertCancellable } from './ipd-account.service';
import type { IpdActor } from './ipd-actor';
import { IpdAdmissionsService } from './ipd-admissions.service';
import { parseCancelAsk, parseCancelDecision, parseCancelRefusal } from './ipd-admission.rules';
import { bedView, BED_INCLUDE } from './ipd-bed-view';
import { liveCharges } from './ipd-bring-up-to-date';
import { addDays } from './ipd-day-count';
import { conflict, isRuleViolation, isUniqueViolation, notFound } from './ipd-errors';
import { signableOf } from './ipd-tally-state';
import { IPD_AUDIT, IPD_MODULE, IPD_PERMISSIONS } from './ipd.config';

/** How many waiting and decided requests the screen lists; the counts are always whole. */
const SHOWN = 50;
const DECIDED_DAYS = 7;

const INCLUDE = {
  requester: { select: { displayName: true } },
  decider: { select: { displayName: true } },
  admission: { select: { id: true, ipNumber: true, patient: { select: { name: true } } } },
} satisfies Prisma.IpdCancelRequestInclude;

type Row = Prisma.IpdCancelRequestGetPayload<{ include: typeof INCLUDE }>;

const shown = (r: Row) => ({
  id: r.id,
  admissionId: r.admission.id,
  ipNumber: r.admission.ipNumber,
  patientName: r.admission.patient.name,
  reason: r.reason,
  status: r.status,
  requestedAt: r.requestedAt,
  requestedBy: r.requester.displayName,
  decidedAt: r.decidedAt,
  decidedBy: r.decider?.displayName ?? null,
  decisionNote: r.decisionNote,
});

@Injectable()
export class IpdCancelRequestsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly activity: ActivityService,
    private readonly admissions: IpdAdmissionsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async write<T>(fn: (tx: TenantTx) => Promise<T>): Promise<T> {
    try {
      return await this.tenantDb.withTenant(fn, { timeoutMs: 15_000 });
    } catch (error) {
      if (isUniqueViolation(error)) return conflict('CANCELLATION_ALREADY_ASKED');
      if (isRuleViolation(error)) return conflict('RULE_REFUSED');
      throw error;
    }
  }

  /**
   * Ask. When the admission could not be cancelled today (deposit, discount, charge), that is said at once and
   * no request is made. The same key again from the same person answers the request it made.
   */
  async ask(actor: IpdActor, admissionId: string, body: unknown) {
    const now = this.clock.now();
    const input = parseCancelAsk(body);
    const where = { tenantId: actor.tenantId, branchId: actor.branchId };
    return this.write(async (tx) => {
      const replay = async () => {
        const made = await tx.ipdCancelRequest.findFirst({
          where: { ...where, idempotencyKey: input.idempotencyKey },
        });
        if (!made) return null;
        const same =
          made.admissionId === admissionId &&
          made.requestedBy === actor.userId &&
          made.reason === input.reason;
        return same ? { id: made.id } : conflict('REQUEST_KEY_REUSED');
      };
      const before = await replay();
      if (before) return before;
      const admission = await this.admissions.lockActive(tx, actor, admissionId);
      this.activity.label(admission.ipNumber);
      // of two presses at once the second waited for the lock: it sees the first now
      const again = await replay();
      if (again) return again;
      await assertCancellable(tx, actor.tenantId, admissionId);
      const waiting = await tx.ipdCancelRequest.count({
        where: { ...where, admissionId, status: 'REQUESTED' },
      });
      if (waiting > 0) return conflict('CANCELLATION_ALREADY_ASKED');
      const row = await tx.ipdCancelRequest.create({
        data: {
          ...where,
          admissionId,
          reason: input.reason,
          requestedBy: actor.userId,
          requestedAt: now,
          idempotencyKey: input.idempotencyKey,
        },
      });
      await this.admissions.audit(tx, actor, IPD_AUDIT.cancellationRequest, admission);
      return { id: row.id };
    });
  }

  /** What waits, with what approving would undo, and what was decided in the last 7 days. */
  async list(actor: IpdActor) {
    const now = this.clock.now();
    // amounts only for who may see charges
    const seesMoney = await this.access.can(
      IPD_PERMISSIONS.chargesRead,
      actor.branchId,
      IPD_MODULE,
    );
    return this.tenantDb.withTenant(async (tx) => {
      const opd = await tx.opdSettings.findUnique({ where: { tenantId: actor.tenantId } });
      const zone = opd?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone;
      const today = localDate(now, zone);
      const monthStart = startOfLocalDay(`${today.slice(0, 7)}-01`, zone);
      const weekStart = startOfLocalDay(addDays(today, 1 - DECIDED_DAYS), zone);
      const scope = { tenantId: actor.tenantId, branchId: actor.branchId };
      const [waiting, decided, waitingCount, approved, declined] = await Promise.all([
        tx.ipdCancelRequest.findMany({
          where: { ...scope, status: 'REQUESTED' },
          include: INCLUDE,
          orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
          take: SHOWN,
        }),
        tx.ipdCancelRequest.findMany({
          where: { ...scope, status: { not: 'REQUESTED' }, decidedAt: { gte: weekStart } },
          include: INCLUDE,
          orderBy: [{ decidedAt: 'desc' }, { id: 'desc' }],
          // one more than is shown, to say that there are more
          take: SHOWN + 1,
        }),
        tx.ipdCancelRequest.count({ where: { ...scope, status: 'REQUESTED' } }),
        tx.ipdCancelRequest.count({
          where: { ...scope, status: 'APPROVED', decidedAt: { gte: monthStart } },
        }),
        tx.ipdCancelRequest.count({
          where: { ...scope, status: 'DECLINED', decidedAt: { gte: monthStart } },
        }),
      ]);
      const ids = waiting.map((r) => r.admissionId);
      const inThese = { tenantId: actor.tenantId, admissionId: { in: ids } };
      const [beds, charges, unsigned] = await Promise.all([
        tx.ipdBedAssignment.findMany({
          where: { ...inThese, toAt: null },
          include: BED_INCLUDE,
        }),
        tx.ipdCharge.findMany({
          where: inThese,
          select: {
            id: true,
            admissionId: true,
            entryType: true,
            reversesId: true,
            source: true,
            amountPaise: true,
          },
        }),
        tx.ipdTallyEntry.findMany({
          where: { ...inThese, signatures: { none: {} } },
          select: { id: true, admissionId: true, reversesId: true },
        }),
      ]);
      const waitingForDoctor = await signableOf(tx, actor.tenantId, unsigned);
      const daily = liveCharges(charges).filter((c) => c.source === 'DAILY');
      return {
        counts: {
          waiting: waitingCount,
          approvedThisMonth: approved,
          declinedThisMonth: declined,
        },
        waiting: waiting.map((r) => {
          const bed = beds.find((b) => b.admissionId === r.admissionId);
          return {
            ...shown(r),
            /** Asked for by the caller, who therefore cannot decide it. */
            mine: r.requestedBy === actor.userId,
            bed: bed ? bedView(bed) : null,
            ...(seesMoney
              ? {
                  dailyChargesPaise: daily
                    .filter((c) => c.admissionId === r.admissionId)
                    .reduce((total, c) => total + c.amountPaise, 0),
                }
              : {}),
            unsignedTally: waitingForDoctor.filter((e) => e.admissionId === r.admissionId).length,
          };
        }),
        decided: decided.slice(0, SHOWN).map(shown),
        ...(decided.length > SHOWN ? { moreDecided: true } : {}),
      };
    });
  }

  /**
   * Approve: the same cancel, with the same checks, at this moment. Lock order: the admission, then the request.
   * A refusal (a deposit, discount or charge appeared meanwhile) rolls everything back: the request still waits.
   */
  async approve(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const { note } = parseCancelDecision(body);
    return this.write(async (tx) => {
      const request = await this.lockedRequestOf(tx, actor, id);
      if (request.status !== 'REQUESTED') {
        if (request.status === 'APPROVED' && request.decidedBy === actor.userId) return { id };
        return conflict('ALREADY_DECIDED');
      }
      if (request.requestedBy === actor.userId) return conflict('OWN_REQUEST');
      const admission = await this.admissions.lockActive(tx, actor, request.admissionId);
      this.activity.label(admission.ipNumber);
      await this.decide(tx, actor, id, 'APPROVED', note, now);
      await this.admissions.cancelLocked(tx, actor, admission, request.reason, now);
      await this.admissions.audit(tx, actor, IPD_AUDIT.cancellationApprove, admission);
      return { id };
    });
  }

  async reject(actor: IpdActor, id: string, body: unknown) {
    const now = this.clock.now();
    const { note } = parseCancelRefusal(body);
    return this.write(async (tx) => {
      const request = await this.lockedRequestOf(tx, actor, id);
      if (request.status !== 'REQUESTED') {
        if (request.status === 'DECLINED' && request.decidedBy === actor.userId) return { id };
        return conflict('ALREADY_DECIDED');
      }
      if (request.requestedBy === actor.userId) return conflict('OWN_REQUEST');
      const admission = await this.admissions.lockActive(tx, actor, request.admissionId);
      this.activity.label(admission.ipNumber);
      await this.decide(tx, actor, id, 'DECLINED', note, now);
      await this.admissions.audit(tx, actor, IPD_AUDIT.cancellationReject, admission);
      return { id };
    });
  }

  /**
   * The request, read again once its admission is locked: the same decision sent twice at once then finds the
   * first one's answer. An ended admission is locked too (no update, which the database refuses on a cancelled
   * one); whether it may still be decided on is checked after.
   */
  private async lockedRequestOf(tx: TenantTx, actor: IpdActor, id: string) {
    const { admissionId } = await this.requestOf(tx, actor, id);
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM ipd_admissions
                  WHERE tenant_id = ${actor.tenantId} AND id = ${admissionId} FOR NO KEY UPDATE`,
    );
    return this.requestOf(tx, actor, id);
  }

  /** A request of this branch; another hospital's or branch's is not found. */
  private async requestOf(tx: TenantTx, actor: IpdActor, id: string) {
    const row = await tx.ipdCancelRequest.findFirst({
      where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
    });
    return row ?? notFound();
  }

  /** Only while it still waits, and never by who asked. Writes the decision columns only (a column grant). */
  private async decide(
    tx: TenantTx,
    actor: IpdActor,
    id: string,
    status: 'APPROVED' | 'DECLINED',
    note: string | null,
    now: Date,
  ): Promise<void> {
    const moved = await tx.ipdCancelRequest.updateMany({
      where: {
        id,
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        status: 'REQUESTED',
        requestedBy: { not: actor.userId },
      },
      data: { status, decidedBy: actor.userId, decidedAt: now, decisionNote: note },
    });
    if (moved.count !== 1) conflict('ALREADY_DECIDED');
  }
}
