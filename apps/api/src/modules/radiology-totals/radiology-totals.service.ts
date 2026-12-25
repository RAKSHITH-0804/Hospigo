import { Inject, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { OPD_SETTINGS_DEFAULTS } from '../opd-masters/opd-settings.defaults';
import { RadiologyConsumablesService } from '../radiology-catalogue/radiology-consumables.service';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { invalid } from '../radiology-core/radiology-errors';
import { RADIOLOGY_REPORT_LIMITS as L } from '../radiology-core/radiology.config';
import { addDays, daysBetween, isIsoDate, localDateOf, startOfLocalDay } from './radiology-day';

/** The most scans looked at for the turnaround average (the newest finished ones). */
const TURNAROUND_SAMPLE = 5000;
const TOP_SCANS = 20;

export type TotalsQuery = { from?: string; to?: string; days?: number; skipStock?: boolean };

const minutes = (a: Date, b: Date): number =>
  Math.max(0, Math.round((b.getTime() - a.getTime()) / 60_000));
const average = (values: number[]): number | null =>
  values.length === 0 ? null : Math.round(values.reduce((s, v) => s + v, 0) / values.length);

/**
 * Radiology R7: the admin totals. Everything is read from the bills, the scans and the counts that already exist (nothing is
 * stored twice), for the ACTIVE branch and a range of the hospital's days. Money is whole paise. The route that serves this
 * needs radiology.reports.read; the people without it never get a rupee figure from any other Radiology route.
 */
@Injectable()
export class RadiologyTotalsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly consumables: RadiologyConsumablesService,
    private readonly access: AccessService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async summary(actor: RadiologyActor, query: TotalsQuery) {
    // the hospital's zone first, so the range is checked (and refused) before the big read opens
    const timezone = await this.tenantDb.withTenant(async (tx) => {
      const settings = await tx.opdSettings.findUnique({ where: { tenantId: actor.tenantId } });
      return settings?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone;
    });
    const today = localDateOf(this.clock.now(), timezone);
    const to = query.to ?? today;
    if (!isIsoDate(to)) {
      return invalid('to', 'DATE_INVALID');
    }
    const from = query.from ?? addDays(to, -((query.days ?? L.defaultRangeDays) - 1));
    if (!isIsoDate(from)) {
      return invalid('from', 'DATE_INVALID');
    }
    if (from > to) {
      return invalid('from', 'AFTER_TO');
    }
    if (daysBetween(from, to) + 1 > L.maxRangeDays) {
      return invalid('to', 'RANGE_TOO_LONG');
    }
    // inpatient amounts only for who may see inpatient charges
    const seesInpatientMoney = await this.access.can('ipd.charges.read', actor.branchId, 'IPD');
    return this.tenantDb.withTenant(async (tx) => {
      const start = startOfLocalDay(from, timezone);
      const end = startOfLocalDay(addDays(to, 1), timezone);
      const study = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        createdAt: { gte: start, lt: end },
      };

      const [lines, refunds, statusCounts, openCounts, finished] = await Promise.all([
        tx.billLine.groupBy({
          by: ['chargeItemId'],
          where: { tenantId: actor.tenantId, radiologyStudy: { is: study } },
          _sum: { lineTotalPaise: true },
          _count: { _all: true },
        }),
        tx.bill.aggregate({
          where: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            radiologyStudies: { some: study },
          },
          _sum: { refundedPaise: true },
        }),
        // billed scans only: inpatient ones are counted on their own below
        tx.radiologyStudy.groupBy({
          by: ['status'],
          where: { ...study, billId: { not: null } },
          _count: { _all: true },
        }),
        // what is waiting right now (not limited to the range)
        tx.radiologyStudy.groupBy({
          by: ['status'],
          where: { tenantId: actor.tenantId, branchId: actor.branchId },
          _count: { _all: true },
        }),
        tx.radiologyStudy.findMany({
          where: { ...study, status: { in: ['DONE', 'REPORTED'] } },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          take: TURNAROUND_SAMPLE,
          select: { createdAt: true, doneAt: true, reportedAt: true },
        }),
      ]);

      const inpatient = await tx.radiologyStudy.findMany({
        where: { ...study, billId: null, status: { not: 'NOT_DONE' } },
        select: { status: true, order: { select: { ipdOrder: { select: { pricePaise: true } } } } },
      });

      const itemIds = lines.map((l) => l.chargeItemId).filter((id): id is string => id !== null);
      const items = await tx.chargeItem.findMany({
        where: { tenantId: actor.tenantId, id: { in: itemIds } },
        select: { id: true, code: true, name: true, modality: true },
      });
      const itemOf = new Map(items.map((i) => [i.id, i]));
      const perScan = lines
        .map((l) => {
          const item = l.chargeItemId ? itemOf.get(l.chargeItemId) : undefined;
          return {
            code: item?.code ?? '',
            name: item?.name ?? '',
            modality: item?.modality ?? null,
            scans: l._count._all,
            billedPaise: l._sum.lineTotalPaise ?? 0,
          };
        })
        .sort((a, b) => b.billedPaise - a.billedPaise || a.code.localeCompare(b.code));
      const byModality = new Map<string, { scans: number; billedPaise: number }>();
      for (const s of perScan) {
        const key = s.modality ?? 'OTHER';
        const cur = byModality.get(key) ?? { scans: 0, billedPaise: 0 };
        cur.scans += s.scans;
        cur.billedPaise += s.billedPaise;
        byModality.set(key, cur);
      }
      const billedPaise = perScan.reduce((s, r) => s + r.billedPaise, 0);
      const refundedPaise = refunds._sum.refundedPaise ?? 0;
      const count = (rows: Array<{ status: string; _count: { _all: number } }>, status: string) =>
        rows.find((r) => r.status === status)?._count._all ?? 0;
      const scans = statusCounts.reduce((s, r) => s + r._count._all, 0);

      const toDone = finished.filter((f) => f.doneAt).map((f) => minutes(f.createdAt, f.doneAt!));
      const toReport = finished
        .filter((f) => f.doneAt && f.reportedAt)
        .map((f) => minutes(f.doneAt!, f.reportedAt!));

      return {
        range: { from, to, timezone },
        totals: {
          scans,
          billedPaise,
          refundedPaise,
          netPaise: billedPaise - refundedPaise,
          done: count(statusCounts, 'DONE') + count(statusCounts, 'REPORTED'),
          reported: count(statusCounts, 'REPORTED'),
        },
        ...(inpatient.length > 0
          ? {
              inpatient: {
                scans: inpatient.length,
                done: inpatient.filter((s) => s.status === 'DONE' || s.status === 'REPORTED')
                  .length,
                reported: inpatient.filter((s) => s.status === 'REPORTED').length,
                ...(seesInpatientMoney
                  ? {
                      chargedPaise: inpatient.reduce(
                        (sum, s) => sum + (s.order.ipdOrder?.pricePaise ?? 0),
                        0,
                      ),
                    }
                  : {}),
              },
            }
          : {}),
        byModality: [...byModality.entries()]
          .map(([modality, v]) => ({ modality, ...v }))
          .sort((a, b) => b.billedPaise - a.billedPaise || a.modality.localeCompare(b.modality)),
        topScans: perScan.slice(0, TOP_SCANS),
        turnaround: {
          sampleSize: finished.length,
          billedToDoneMinutes: average(toDone),
          doneToReportedMinutes: average(toReport),
        },
        waiting: {
          toScan: count(openCounts, 'BILLED'),
          inProgress: count(openCounts, 'IN_PROGRESS'),
          toReport: count(openCounts, 'DONE'),
        },
        lowStock: query.skipStock
          ? []
          : (await this.consumables.lowStock(actor)).slice(0, L.lowStockMax),
      };
    });
  }

  /**
   * How many scans of the active branch got their report today (the hospital's day): counted by the moment the report
   * was made, not by the day the scan was billed. A count only, no money.
   */
  async reportedToday(actor: RadiologyActor): Promise<number> {
    return this.tenantDb.withTenant(async (tx) => {
      const settings = await tx.opdSettings.findUnique({ where: { tenantId: actor.tenantId } });
      const timezone = settings?.timezone ?? OPD_SETTINGS_DEFAULTS.timezone;
      const today = localDateOf(this.clock.now(), timezone);
      return tx.radiologyStudy.count({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          status: 'REPORTED',
          reportedAt: {
            gte: startOfLocalDay(today, timezone),
            lt: startOfLocalDay(addDays(today, 1), timezone),
          },
        },
      });
    });
  }

  /** Today's figures for the dashboard (the same numbers as the summary for one day). */
  async today(actor: RadiologyActor) {
    const s = await this.summary(actor, { days: 1, skipStock: true });
    return {
      range: s.range,
      totals: s.totals,
    };
  }

  async exportXlsx(actor: RadiologyActor, query: TotalsQuery): Promise<Buffer> {
    const s = await this.summary(actor, query);
    const book = new ExcelJS.Workbook();
    const text = (value: string): ExcelJS.CellValue => ({ richText: [{ text: value }] });
    const rupees = (paise: number): number => Math.round(paise) / 100;
    const sheet = (name: string, head: string[]) => {
      const w = book.addWorksheet(name);
      w.addRow(head).font = { bold: true };
      return w;
    };
    const sum = sheet('Summary', ['Item', 'Value']);
    sum.addRow([text('From'), text(s.range.from)]);
    sum.addRow([text('To'), text(s.range.to)]);
    sum.addRow([text('Scans billed'), s.totals.scans]);
    sum.addRow([text('Billed (Rs)'), rupees(s.totals.billedPaise)]);
    sum.addRow([text('Refunded (Rs)'), rupees(s.totals.refundedPaise)]);
    sum.addRow([text('Net (Rs)'), rupees(s.totals.netPaise)]);
    sum.addRow([text('Scans done'), s.totals.done]);
    sum.addRow([text('Scans reported'), s.totals.reported]);
    if (s.inpatient) {
      sum.addRow([text('Inpatient scans'), s.inpatient.scans]);
      sum.addRow([text('Inpatient scans done'), s.inpatient.done]);
      if (s.inpatient.chargedPaise !== undefined) {
        sum.addRow([text('Charged to admissions (Rs)'), rupees(s.inpatient.chargedPaise)]);
      }
    }
    const kinds = sheet('By kind of scan', ['Kind', 'Scans', 'Billed (Rs)']);
    for (const r of s.byModality) {
      kinds.addRow([text(r.modality), r.scans, rupees(r.billedPaise)]);
    }
    const top = sheet('By scan', ['Code', 'Scan', 'Kind', 'Scans', 'Billed (Rs)']);
    for (const r of s.topScans) {
      top.addRow([
        text(r.code),
        text(r.name),
        text(r.modality ?? ''),
        r.scans,
        rupees(r.billedPaise),
      ]);
    }
    const stock = sheet('Low stock', ['Item', 'On hand', 'Alert level']);
    for (const r of s.lowStock) {
      stock.addRow([text(r.name), r.onHand, r.lowStockLevel]);
    }
    return Buffer.from(await book.xlsx.writeBuffer());
  }
}
