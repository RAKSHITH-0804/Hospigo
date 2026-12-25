import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { readHospitalNumber } from '../../database/hospital-number';
import { TenantDb } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { IpdWaitingService, type IpdWaiting } from '../ipd/ipd-waiting.service';
import { ownDoctorId } from '../opd-clinical/clinical-visit';
import { OPD_LONG_WAIT, OPD_SETTINGS_DEFAULTS } from '../opd-masters/opd-settings.defaults';
import type { Actor } from '../opd-visits/opd-visits.service';

/** The trend charts show this many days; the payment mix and top doctors use the longer window. */
export const DASHBOARD_TREND_DAYS = 14;
export const DASHBOARD_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;
const OPEN_STATUSES = ['WAITING', 'IN_CONSULTATION'];

export type DashboardSummary = {
  branchId: string;
  /** BRANCH: the active branch only. ALL: the combined view of the caller's branches (Phase 2.2). */
  scope: 'BRANCH' | 'ALL';
  branchIds: string[];
  /** Which blocks the caller may see (the screens show only these). */
  sections: {
    money: boolean;
    queue: boolean;
    vitals: boolean;
    doctor: boolean;
    approvals: boolean;
  };
  today: {
    registrations: number;
    visits: number;
    waiting: number;
    completed: number;
    /** Waiting longer than `longWaitMinutes` (null when the caller may not see the queue). */
    longWaiting: number | null;
    /** The hospital's own number of minutes after which a wait is long. */
    longWaitMinutes: number;
    collectionPaise: number | null;
  };
  trend: Array<{ date: string; visits: number; collectionPaise: number | null }>;
  /** `code` is the payment mode code, for the click-through to the report. */
  paymentMix: Array<{ mode: string; code: string; amountPaise: number }>;
  /** `doctorId` is the doctor profile, for the click-through to the report. */
  topDoctors: Array<{ doctor: string; doctorCode: string; visits: number }>;
  vitals: { waiting: number; recordedToday: number } | null;
  doctor: { myWaiting: number; mySeenToday: number } | null;
  pendingApprovals: number | null;
  /**
   * What waits for an Admin in Inpatient, of the ACTIVE branch (also in the all-branches view); null when the
   * caller may act on none of it.
   */
  ipd: IpdWaiting | null;
};

/** The Home dashboard shows numbers only, never which admissions; null when there is nothing to tell. */
function countsOnly(waiting: IpdWaiting): IpdWaiting | null {
  const counts = { ...waiting };
  delete counts.discountAdmissions;
  return Object.keys(counts).length > 0 ? counts : null;
}

/**
 * Step 2.1d: the numbers behind the dashboards. Everything is counted from real rows of the active
 * branch; nothing is invented here or on the screen. A block the caller may not see (money,
 * clinical) is left out by the permission checks.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly ipdWaiting: IpdWaitingService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * `allBranches`: the combined view of every branch the caller may read (Phase 2.2). It needs the
   * permission on SEVERAL branches (a Super Admin, or an Admin given more than one branch); each block
   * is counted over exactly those branches. Anyone else gets a 403.
   */
  async summary(actor: Actor, allBranches = false): Promise<DashboardSummary> {
    let scopeIds = [actor.branchId];
    if (allBranches) {
      scopeIds = await this.access.permittedBranches('opd.billing.read', 'OPD');
      const more = await this.access.permittedBranches('opd.visits.read', 'OPD');
      scopeIds = scopeIds.length > 1 ? scopeIds : more;
      if (scopeIds.length < 2) {
        throw new ForbiddenException();
      }
    }
    const inScope = { in: scopeIds };
    const [money, queue, vitalsRead, approvals, ipd] = await Promise.all([
      this.access.can('opd.billing.read', actor.branchId, 'OPD'),
      this.access.can('opd.visits.read', actor.branchId, 'OPD'),
      this.access.can('opd.vitals.read', actor.branchId, 'OPD'),
      this.access.can('opd.refunds.approve', actor.branchId, 'OPD'),
      this.ipdWaiting.counts(actor),
    ]);
    return this.tenantDb.withTenant(async (tx) => {
      const settings = await tx.opdSettings.findFirst({ where: { tenantId: actor.tenantId } });
      const timeZone = settings?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone;
      const longWaitMinutes = await readHospitalNumber(tx, actor.tenantId, OPD_LONG_WAIT);
      const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone });
      const now = this.clock.now();
      const today = dayKey(now);
      const keys = Array.from({ length: DASHBOARD_TREND_DAYS }, (_, i) =>
        dayKey(new Date(now.getTime() - (DASHBOARD_TREND_DAYS - 1 - i) * DAY_MS)),
      );
      const since = new Date(now.getTime() - (DASHBOARD_WINDOW_DAYS + 1) * DAY_MS);
      const sinceDay = new Date(`${dayKey(since)}T00:00:00.000Z`);
      const recent = new Date(now.getTime() - 2 * DAY_MS);
      const own = await ownDoctorId(tx, actor);

      const visits = queue
        ? await tx.opdVisit.findMany({
            where: {
              tenantId: actor.tenantId,
              branchId: inScope,
              visitDate: { gte: sinceDay },
              status: { not: 'CANCELLED' },
              // a reception scan order is not a consultation, and a Report review is a free look at a report: neither is
              // in the queue counts or the doctor numbers
              visitType: { notIn: ['SCAN_ORDER', 'REPORT_REVIEW'] },
            },
            select: {
              id: true,
              visitDate: true,
              status: true,
              queuedAt: true,
              doctorProfileId: true,
              doctor: { select: { code: true, user: { select: { displayName: true } } } },
            },
          })
        : [];
      // a visit belongs to its visit date (the business day), not to the moment the row was written
      const visitDay = (v: { visitDate: Date }) => v.visitDate.toISOString().slice(0, 10);
      const todays = visits.filter((v) => visitDay(v) === today);

      const newPatients = await tx.patient.findMany({
        where: {
          tenantId: actor.tenantId,
          registeredBranchId: inScope,
          createdAt: { gte: recent },
        },
        select: { createdAt: true },
      });
      const registrations = newPatients.filter((p) => dayKey(p.createdAt) === today).length;

      const payments = money
        ? await tx.payment.findMany({
            where: { tenantId: actor.tenantId, branchId: inScope, paidAt: { gte: since } },
            select: {
              amountPaise: true,
              paidAt: true,
              paymentMode: { select: { name: true, code: true } },
            },
          })
        : [];
      // money given back comes off the day it was given back, as in the collection report
      const refunds = money
        ? await tx.refund.findMany({
            where: { tenantId: actor.tenantId, branchId: inScope, refundedAt: { gte: since } },
            select: { amountPaise: true, refundedAt: true },
          })
        : [];
      const collectionByDay = new Map<string, number>();
      const mix = new Map<string, { name: string; amountPaise: number }>();
      for (const p of payments) {
        const key = dayKey(p.paidAt);
        collectionByDay.set(key, (collectionByDay.get(key) ?? 0) + p.amountPaise);
        const code = p.paymentMode.code;
        mix.set(code, {
          name: p.paymentMode.name,
          amountPaise: (mix.get(code)?.amountPaise ?? 0) + p.amountPaise,
        });
      }

      for (const r of refunds) {
        const key = dayKey(r.refundedAt);
        collectionByDay.set(key, (collectionByDay.get(key) ?? 0) - r.amountPaise);
      }

      // keyed by the doctor code: it is what the collection report filters by
      const perDoctor = new Map<string, { name: string; visits: number }>();
      for (const v of visits) {
        if (!v.doctorProfileId || !v.doctor) {
          continue;
        }
        perDoctor.set(v.doctor.code, {
          name: v.doctor.user.displayName,
          visits: (perDoctor.get(v.doctor.code)?.visits ?? 0) + 1,
        });
      }

      let vitals: DashboardSummary['vitals'] = null;
      if (vitalsRead) {
        const recorded = await tx.visitVitals.findMany({
          where: { tenantId: actor.tenantId, branchId: inScope, createdAt: { gte: recent } },
          select: { visitId: true, createdAt: true },
        });
        const hasVitals = new Set(recorded.map((r) => r.visitId));
        const recordedToday = new Set(
          recorded.filter((r) => dayKey(r.createdAt) === today).map((r) => r.visitId),
        );
        vitals = {
          waiting: todays.filter((v) => v.status === 'WAITING' && !hasVitals.has(v.id)).length,
          recordedToday: recordedToday.size,
        };
      }

      const pendingApprovals = approvals
        ? await tx.refundRequest.count({
            where: {
              tenantId: actor.tenantId,
              branchId: inScope,
              status: 'REQUESTED',
              // requests of bills only: deposit refunds are approved on the inpatient screens
              billId: { not: null },
            },
          })
        : null;

      return {
        branchId: actor.branchId,
        scope: allBranches ? ('ALL' as const) : ('BRANCH' as const),
        branchIds: scopeIds,
        sections: { money, queue, vitals: vitalsRead, doctor: own !== null, approvals },
        today: {
          registrations,
          visits: todays.length,
          waiting: todays.filter((v) => OPEN_STATUSES.includes(v.status)).length,
          completed: todays.filter((v) => v.status === 'COMPLETED').length,
          longWaiting: queue
            ? todays.filter(
                (v) =>
                  v.status === 'WAITING' &&
                  v.queuedAt !== null &&
                  now.getTime() - v.queuedAt.getTime() > longWaitMinutes * 60_000,
              ).length
            : null,
          longWaitMinutes,
          collectionPaise: money ? (collectionByDay.get(today) ?? 0) : null,
        },
        trend: keys.map((date) => ({
          date,
          visits: visits.filter((v) => visitDay(v) === date).length,
          collectionPaise: money ? (collectionByDay.get(date) ?? 0) : null,
        })),
        paymentMix: [...mix]
          .map(([code, m]) => ({ mode: m.name, code, amountPaise: m.amountPaise }))
          .sort((a, b) => b.amountPaise - a.amountPaise),
        topDoctors: [...perDoctor]
          .map(([doctorCode, d]) => ({ doctor: d.name, doctorCode, visits: d.visits }))
          .sort((a, b) => b.visits - a.visits)
          .slice(0, 5),
        vitals,
        doctor:
          own === null
            ? null
            : {
                myWaiting: todays.filter(
                  (v) => v.doctorProfileId === own && OPEN_STATUSES.includes(v.status),
                ).length,
                mySeenToday: todays.filter(
                  (v) => v.doctorProfileId === own && v.status === 'COMPLETED',
                ).length,
              },
        pendingApprovals,
        ipd: countsOnly(ipd),
      };
    });
  }
}
