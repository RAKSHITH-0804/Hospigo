import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import type { Prisma } from '../../generated/prisma';
import { AccessService } from '../access/access.service';
import { ActivityService } from '../activity/activity.service';
import { localDate, startOfLocalDay } from '../opd-prices/local-date';
import { RadiologyReportsService } from '../radiology-reports/radiology-reports.service';
import type { IpdActor } from './ipd-actor';
import { hospitalZone, readAdmission, type AdmissionStay } from './ipd-bring-up-to-date';
import { forbidden, ipdError, isUniqueViolation, notFound } from './ipd-errors';
import { fields, whole } from './ipd-setup.rules';
import { EARLIER_RESULTS, IPD_AUDIT, IPD_LIMITS, IPD_MODULE, IPD_PERMISSIONS } from './ipd.config';

/** What the Result column says. A code, never a name of a test. */
export type EarlierResult =
  | 'REPORT'
  | 'REPORT_NOT_READY'
  | 'NOT_DONE_YET'
  | 'NEW_ORDER_NEEDED'
  | 'PAID_NO_RESULT'
  | 'ORDERED_NO_RESULT'
  | 'DONE_NO_RESULT';

/** Everything a row is made from. No price, total, refund amount or bill number leaves this file. */
const SELECT = {
  id: true,
  nameSnapshot: true,
  createdAt: true,
  chargeItem: { select: { category: true } },
  doctor: { select: { printedName: true, user: { select: { displayName: true } } } },
  // read only to leave out a test whose bill was given back in full, or to say a scan needs a new order
  billLine: { select: { bill: { select: { totalPaise: true, refundedPaise: true } } } },
  ipdOrder: { select: { status: true, admission: { select: { ipNumber: true } } } },
  radiologyStudy: {
    select: {
      status: true,
      reports: { where: { isCurrent: true }, select: { id: true, version: true, createdAt: true } },
    },
  },
} satisfies Prisma.InvestigationOrderSelect;

type Row = Prisma.InvestigationOrderGetPayload<{ select: typeof SELECT }>;

const admittedAtOf = (a: AdmissionStay): Date =>
  a.effectiveAdmittedAt ?? a.correctedAdmittedAt ?? a.admittedAt;

/** A calendar day (YYYY-MM-DD) some days later or earlier. */
const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * The window in whole days of the hospital: it ends with the admission day (`end`, not included) and starts
 * `days` days before that day.
 */
export function earlierWindow(admittedAt: Date, days: number, zone: string) {
  const day = localDate(admittedAt, zone);
  return {
    since: startOfLocalDay(addDays(day, -days), zone),
    end: startOfLocalDay(addDays(day, 1), zone),
  };
}

/** Money all given back: the test was never paid for in the end. A part refund cannot be tied to one test. */
const fullyRefunded = (row: Row): boolean => {
  const bill = row.billLine?.bill;
  return Boolean(bill && bill.totalPaise > 0 && bill.refundedPaise >= bill.totalPaise);
};

function resultOf(row: Row): EarlierResult {
  const study = row.radiologyStudy;
  if (study) {
    if (study.reports.length > 0) return 'REPORT';
    if (study.status === 'DONE' || study.status === 'REPORTED') return 'REPORT_NOT_READY';
    // after any refund on a bill, a scan on it that is not done can never be done
    const refunded = (row.billLine?.bill.refundedPaise ?? 0) > 0;
    return refunded ? 'NEW_ORDER_NEEDED' : 'NOT_DONE_YET';
  }
  if (!row.ipdOrder) return 'PAID_NO_RESULT';
  return row.ipdOrder.status === 'DONE' ? 'DONE_NO_RESULT' : 'ORDERED_NO_RESULT';
}

/**
 * "Results from before this admission" (docs/ipd/earlier-results-plan.md): the patient's own earlier tests and
 * scans of this branch, read only. The list and the report route run the SAME filter, so a report opens only
 * when its row is listed.
 */
@Injectable()
export class IpdEarlierResultsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly activity: ActivityService,
    private readonly reports: RadiologyReportsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // ------------------------------------------------------------------------------------ the setting

  /** The hospital's look-back days: the newest saved value, or the default. */
  async days(tx: TenantTx, tenantId: string): Promise<number> {
    const row = await tx.hospitalSetting.findFirst({
      where: { tenantId, key: EARLIER_RESULTS.settingKey, isActive: true },
      orderBy: { effectiveFrom: 'desc' },
      select: { value: true },
    });
    const value = row?.value;
    return typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= EARLIER_RESULTS.minDays &&
      value <= EARLIER_RESULTS.maxDays
      ? value
      : EARLIER_RESULTS.defaultDays;
  }

  /** The number is the hospital's, so only who holds the set-up right in EVERY branch changes it. */
  async canEditDays(): Promise<boolean> {
    const branches = await this.access.hospitalWideBranches(IPD_PERMISSIONS.setupWrite, IPD_MODULE);
    return branches.length > 0;
  }

  async saveDays(actor: IpdActor, body: unknown) {
    const days = whole(
      fields(body, ['days']),
      'days',
      EARLIER_RESULTS.minDays,
      EARLIER_RESULTS.maxDays,
    );
    if (!(await this.canEditDays())) throw ipdError(403, 'BRANCH_SCOPE_FORBIDDEN');
    const now = this.clock.now();
    const save = () =>
      this.tenantDb.withTenant(async (tx) => {
        const at = {
          tenantId: actor.tenantId,
          key: EARLIER_RESULTS.settingKey,
          effectiveFrom: now,
        };
        // every change is a new row; two saves of the same instant share one
        const row = await tx.hospitalSetting.upsert({
          where: { tenantId_key_effectiveFrom: at },
          create: { ...at, value: days },
          update: { value: days },
          select: { id: true },
        });
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            branchId: actor.branchId,
            action: IPD_AUDIT.earlierResultsDaysUpdate,
            entityType: 'hospital_setting',
            entityId: row.id,
            metadata: { days },
          },
        });
        return { days };
      });
    try {
      return await save();
    } catch (error) {
      // the other save of the same instant made the row between our look and our write
      if (isUniqueViolation(error)) return save();
      throw error;
    }
  }

  // ------------------------------------------------------------------------------------ the list

  /**
   * This patient, this branch, ordered no later than the end of the admission day; ordered, paid, done or
   * reported on or after the day `days` before it. Paid at OPD or the counter, or raised on an earlier
   * admission. Never this admission's own, never an unpaid or cancelled one.
   */
  private async rows(
    tx: TenantTx,
    actor: IpdActor,
    admission: AdmissionStay,
    days: number,
    orderId?: string,
  ): Promise<Row[]> {
    if (admission.status === 'CANCELLED') return [];
    const zone = await hospitalZone(tx, actor.tenantId);
    const admitted = admittedAtOf(admission);
    const { since, end } = earlierWindow(admitted, days, zone);
    const rows = await tx.investigationOrder.findMany({
      where: {
        ...(orderId ? { id: orderId } : {}),
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        visit: { patientId: admission.patientId },
        createdAt: { lt: end },
        AND: [
          {
            OR: [
              { status: 'BILLED' },
              {
                status: 'ON_ADMISSION',
                ipdOrder: {
                  is: {
                    admissionId: { not: admission.id },
                    status: { in: ['ORDERED', 'DONE'] },
                    admission: { effectiveAdmittedAt: { lt: admitted } },
                  },
                },
              },
            ],
          },
          {
            OR: [
              { createdAt: { gte: since } },
              { billLine: { is: { bill: { createdAt: { gte: since } } } } },
              { ipdOrder: { is: { doneAt: { gte: since } } } },
              {
                radiologyStudy: {
                  is: {
                    OR: [
                      { doneAt: { gte: since } },
                      { reportedAt: { gte: since } },
                      { reports: { some: { createdAt: { gte: since } } } },
                    ],
                  },
                },
              },
            ],
          },
        ],
      },
      select: SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.filter((r) => !fullyRefunded(r));
  }

  private async needSheets(actor: IpdActor): Promise<void> {
    if (!(await this.access.can(IPD_PERMISSIONS.sheetsRead, actor.branchId, IPD_MODULE))) {
      forbidden('SHEETS_NEEDED');
    }
  }

  async list(actor: IpdActor, admissionId: string, page: unknown) {
    await this.needSheets(actor);
    const asked = Number(page);
    const pages = Number.isInteger(asked)
      ? Math.min(Math.max(asked, 1), EARLIER_RESULTS.maxPages)
      : 1;
    return this.tenantDb.withTenant(async (tx) => {
      const admission = await readAdmission(tx, actor, admissionId);
      this.activity.label(admission.ipNumber);
      const days = await this.days(tx, actor.tenantId);
      const rows = await this.rows(tx, actor, admission, days);
      const shown = rows.slice(0, pages * EARLIER_RESULTS.pageSize);
      return {
        days,
        cancelled: admission.status === 'CANCELLED',
        more: rows.length > shown.length && pages < EARLIER_RESULTS.maxPages,
        items: shown.map((r) => {
          const report = r.radiologyStudy?.reports[0];
          return {
            id: r.id,
            name: r.nameSnapshot,
            group: r.chargeItem.category === 'RADIOLOGY' ? 'SCAN' : 'LAB',
            orderedAt: r.createdAt,
            doctorName: r.doctor
              ? (r.doctor.printedName ?? r.doctor.user.displayName)
              : (null as string | null),
            /** The earlier admission it was raised on; null: outpatient or counter. */
            fromIpNumber: r.ipdOrder?.admission.ipNumber ?? null,
            result: resultOf(r),
            report: report ? { at: report.createdAt, replaced: report.version > 1 } : null,
          };
        }),
      };
    });
  }

  /** The current report of one listed row. It takes no patient and no report id. */
  async report(actor: IpdActor, admissionId: string, orderId: string) {
    await this.needSheets(actor);
    if (!IPD_LIMITS.idPattern.test(orderId)) return notFound();
    const reportId = await this.tenantDb.withTenant(async (tx) => {
      const admission = await readAdmission(tx, actor, admissionId);
      const days = await this.days(tx, actor.tenantId);
      const [row] = await this.rows(tx, actor, admission, days, orderId);
      const report = row?.radiologyStudy?.reports[0];
      if (!report) return notFound();
      this.activity.label(admission.ipNumber);
      return report.id;
    });
    return this.reports.open(actor, reportId, { anyDoctor: true });
  }
}
