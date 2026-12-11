import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { PharmacyPrescriptionsService } from '../pharmacy-prescriptions/pharmacy-prescriptions.service';
import { hospitalToday, hospitalZone } from '../pharmacy-stock/engine/stock-time';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import {
  PHARMACY_MODULE_CODE,
  PHARMACY_PERMISSION as P,
} from '../pharmacy-stock/pharmacy-stock.config';
import { PharmacyReportsService } from './pharmacy-reports.service';

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);
const LIST = 5;

const addDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/**
 * The Pharmacy dashboard: every number of the page for THIS branch in one answer. Each block is built only for a person
 * who holds the matching permission, so the same call serves the pharmacist and the admin and no figure is ever sent to a
 * person who may not see it. Money and lists reuse the report queries (one place for the money logic). Nothing here
 * writes anything.
 */
@Injectable()
export class PharmacyDashboardService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly reports: PharmacyReportsService,
    private readonly rx: PharmacyPrescriptionsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async dashboard(actor: PharmacyActor) {
    const can = (code: string) => this.access.can(code, actor.branchId, PHARMACY_MODULE_CODE);
    const [inbox, print, salesRead, stockRead, reportsRead, settings] = await Promise.all([
      can(P.inboxRead),
      can(P.prescriptionsPrint),
      can(P.salesRead),
      can(P.stockRead),
      can(P.reportsRead),
      can(P.settingsWrite),
    ]);
    const mayRx = inbox || print;
    const out: Record<string, unknown> = {};

    // the counts the old home showed (sales, dues, low stock, expiring, missing GST): one tested function
    const home = (await this.reports.home(actor)) as {
      today: string;
      dues?: { customers: number; duePaise: number };
      stock?: { lowStock: number; nearExpiry: number; soonDays: number };
      missingGst?: number;
    };
    out.today = home.today;

    const waiting = mayRx
      ? await this.rx.list(actor, { filter: 'open', pageSize: LIST }, { oldestFirst: true })
      : null;
    if (waiting && 'items' in waiting) {
      out.prescriptions = {
        waiting: waiting.total,
        items: waiting.items.map((r) => ({
          consultationId: r.consultationId,
          patientName: r.patient.name,
          token: r.token,
          doctorName: r.doctorName,
          medicinesToGive: r.pendingCount,
          expiresInDays: r.expiresInDays,
        })),
      };
    }

    if (home.dues) out.dues = home.dues;
    if (home.missingGst !== undefined) out.missingGst = home.missingGst;

    const extra = await this.tenantDb.withTenant(async (tx) => {
      const zone = await hospitalZone(tx, actor.tenantId);
      const today = hospitalToday(this.clock.now(), zone);
      const result: Record<string, unknown> = {};
      if (stockRead && home.stock) {
        const soon = home.stock.soonDays;
        const low = await tx.$queryRaw<
          Array<{ medicineId: string; name: string; reorderLevel: number; onHand: bigint }>
        >`
          SELECT m.id AS "medicineId", m.name, m.reorder_level AS "reorderLevel",
                 coalesce(sum(b.quantity_on_hand), 0) AS "onHand"
            FROM medicines m
            LEFT JOIN pharmacy_stock_batches b ON b.tenant_id = m.tenant_id AND b.medicine_id = m.id
                 AND b.branch_id = ${actor.branchId} AND b.expiry_date >= ${today}::date
           WHERE m.tenant_id = ${actor.tenantId} AND m.active AND m.reorder_level > 0
             AND NOT EXISTS (SELECT 1 FROM pharmacy_branch_medicines pb WHERE pb.tenant_id = m.tenant_id
                             AND pb.branch_id = ${actor.branchId} AND pb.medicine_id = m.id AND NOT pb.enabled)
           GROUP BY m.id, m.name, m.reorder_level
          HAVING coalesce(sum(b.quantity_on_hand), 0) <= m.reorder_level
           ORDER BY coalesce(sum(b.quantity_on_hand), 0)::numeric / m.reorder_level, m.name
           LIMIT ${LIST}`;
        const expiring = await tx.$queryRaw<
          Array<{ medicineName: string; batchNumber: string; expiryDate: string; units: number }>
        >`
          SELECT m.name AS "medicineName", b.batch_number AS "batchNumber", b.expiry_date::text AS "expiryDate",
                 b.quantity_on_hand AS units
            FROM pharmacy_stock_batches b JOIN medicines m ON m.tenant_id = b.tenant_id AND m.id = b.medicine_id
           WHERE b.tenant_id = ${actor.tenantId} AND b.branch_id = ${actor.branchId} AND b.quantity_on_hand > 0
             AND b.expiry_date <= (${today}::date + ${soon}::int)
           ORDER BY b.expiry_date, m.name
           LIMIT ${LIST}`;
        const day = (iso: string) =>
          Math.round(
            (Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
          );
        result.lowStock = {
          count: home.stock.lowStock,
          items: low.map((x) => ({
            medicineId: x.medicineId,
            name: x.name,
            reorderLevel: x.reorderLevel,
            onHand: n(x.onHand),
          })),
        };
        // medicines that went out before their goods were entered (a batch is below 0): receive the goods to fix it
        const negative = await tx.$queryRaw<Array<{ medicines: number }>>`
          SELECT count(DISTINCT b.medicine_id)::int AS medicines
            FROM pharmacy_stock_batches b JOIN medicines m ON m.tenant_id = b.tenant_id AND m.id = b.medicine_id
           WHERE b.tenant_id = ${actor.tenantId} AND b.branch_id = ${actor.branchId}
             AND b.quantity_on_hand < 0 AND m.active`;
        result.negativeStock = { medicines: negative[0]?.medicines ?? 0 };
        result.expiring = {
          count: home.stock.nearExpiry,
          soonDays: soon,
          items: expiring.map((x) => ({ ...x, daysLeft: day(x.expiryDate) })),
        };
      }
      if (salesRead) {
        const money = await this.reports.collectionIn(tx, actor, { from: today, to: today, zone });
        result.sales = {
          bills: money.totals.bills,
          totalPaise: money.totals.soldPaise,
          cashPaise: money.totals.cashPaise,
          upiPaise: money.totals.upiPaise,
          otherPaise: money.totals.otherPaise,
          creditPaise: money.totals.creditPaise,
          returnedPaise: money.totals.returnedPaise,
          returnCount: money.totals.returns,
        };
        const top = await tx.$queryRaw<
          Array<{ name: string; unit: string | null; units: bigint; amount: bigint }>
        >`
          SELECT l.medicine_name AS name, m.unit AS unit, sum(l.quantity_units) AS units,
                 sum(l.line_total_paise) AS amount
            FROM pharmacy_sale_lines l
            JOIN pharmacy_sales s ON s.tenant_id = l.tenant_id AND s.id = l.sale_id
            LEFT JOIN medicines m ON m.tenant_id = l.tenant_id AND m.id = l.medicine_id
           WHERE s.tenant_id = ${actor.tenantId} AND s.branch_id = ${actor.branchId}
             AND (s.created_at AT TIME ZONE ${zone})::date = ${today}::date
           GROUP BY l.medicine_id, l.medicine_name, m.unit
           ORDER BY sum(l.line_total_paise) DESC, l.medicine_name
           LIMIT ${LIST}`;
        result.topSelling = top.map((x) => ({
          name: x.name,
          unit: x.unit,
          quantityUnits: n(x.units),
          amountPaise: n(x.amount),
        }));
        const days = (await this.reports.dailySales(actor, {
          from: addDays(today, -6),
          to: today,
          page: 1,
        })) as { items: Array<{ day: string; netPaise: number }> };
        const byDay = new Map(days.items.map((d) => [d.day, d.netPaise]));
        result.lastDays = Array.from({ length: 7 }, (_, i) => {
          const dayIso = addDays(today, i - 6);
          return { day: dayIso, netPaise: byDay.get(dayIso) ?? 0 };
        });
      }
      if (settings) {
        const [profiles, licences, suppliers, medicines, batches, pharmacists] = await Promise.all([
          tx.pharmacyBusinessProfile.count({
            where: {
              tenantId: actor.tenantId,
              active: true,
              OR: [{ branchId: actor.branchId }, { branchId: null }],
            },
          }),
          tx.pharmacyDrugLicence.count({ where: { tenantId: actor.tenantId, active: true } }),
          tx.pharmacySupplier.count({ where: { tenantId: actor.tenantId, active: true } }),
          tx.medicine.count({ where: { tenantId: actor.tenantId, active: true } }),
          tx.pharmacyStockBatch.count({
            where: { tenantId: actor.tenantId, branchId: actor.branchId },
          }),
          // a person who works with a Pharmacy role of their own (not a system role) at this branch
          tx.roleAssignment.count({
            where: {
              tenantId: actor.tenantId,
              isActive: true,
              user: { isActive: true },
              role: {
                isSystem: false,
                isActive: true,
                permissions: {
                  some: { isActive: true, permission: { code: P.salesWrite } },
                },
              },
              OR: [
                { scopeType: 'HOSPITAL' },
                { branches: { some: { branchId: actor.branchId, isActive: true } } },
              ],
            },
          }),
        ]);
        const steps = [
          { key: 'profile', done: profiles > 0 },
          { key: 'licences', done: licences > 0 },
          { key: 'suppliers', done: suppliers > 0 },
          { key: 'medicines', done: medicines > 0 && (home.missingGst ?? 0) === 0 },
          { key: 'openingStock', done: batches > 0 },
          { key: 'access', done: pharmacists > 0 },
        ];
        result.setup = { steps, done: steps.filter((s) => s.done).length, total: steps.length };
      }
      return result;
    });
    Object.assign(out, extra);

    if (reportsRead) {
      const value = (await this.reports.stockValue(actor, { page: 1 })) as {
        totals: { costPaise: number };
      };
      out.stockValuePaise = value.totals.costPaise;
    }
    // what needs attention on the admin's list (the same counts, with a few names)
    if (settings || salesRead) {
      const low = out.lowStock as { count: number; items: Array<{ name: string }> } | undefined;
      const exp = out.expiring as
        { count: number; soonDays: number; items: Array<{ medicineName: string }> } | undefined;
      out.attention = {
        missingGst: home.missingGst ?? 0,
        lowStockCount: low?.count ?? 0,
        lowStockNames: (low?.items ?? []).slice(0, 3).map((x) => x.name),
        expiringCount: exp?.count ?? 0,
        expiringNames: (exp?.items ?? []).slice(0, 3).map((x) => x.medicineName),
        soonDays: exp?.soonDays ?? 0,
      };
    }
    return out;
  }
}
