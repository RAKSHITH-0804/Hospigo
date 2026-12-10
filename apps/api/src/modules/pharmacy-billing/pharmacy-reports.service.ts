import { Inject, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { Prisma } from '../../generated/prisma';
import { AccessService } from '../access/access.service';
import { hospitalToday, hospitalZone } from '../pharmacy-stock/engine/stock-time';
import { invalid } from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import {
  PHARMACY_MODULE_CODE,
  PHARMACY_PERMISSION as P,
} from '../pharmacy-stock/pharmacy-stock.config';

const PAGE = 25;
const DAYS_PER_PAGE = 31;
const MAX_RANGE_DAYS = 366;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

export type Range = { from: string; to: string; zone: string };

/** Pharmacy Part 18: the admin reports and the home summary. Every list is paginated in the database; money is paise. */
@Injectable()
export class PharmacyReportsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** A date range in the hospital's day (default: today), at most a year. */
  private async rangeOf(
    tx: TenantTx,
    actor: PharmacyActor,
    from?: string,
    to?: string,
  ): Promise<Range> {
    const zone = await hospitalZone(tx, actor.tenantId);
    const today = hospitalToday(this.clock.now(), zone);
    const f = from ?? to ?? today;
    const t = to ?? from ?? today;
    if (
      !ISO.test(f) ||
      !ISO.test(t) ||
      Number.isNaN(Date.parse(f)) ||
      Number.isNaN(Date.parse(t))
    ) {
      return invalid('from', 'DATE_INVALID');
    }
    if (t < f) return invalid('to', 'DATES_ORDER');
    if ((Date.parse(t) - Date.parse(f)) / 86_400_000 >= MAX_RANGE_DAYS)
      return invalid('to', 'RANGE_TOO_LARGE');
    return { from: f, to: t, zone };
  }

  private day(col: string, r: Range) {
    return Prisma.sql`(${Prisma.raw(col)} AT TIME ZONE ${r.zone})::date BETWEEN ${r.from}::date AND ${r.to}::date`;
  }

  // ------------------------------------------------------------------------------------ sales

  async dailySales(actor: PharmacyActor, q: { from?: string; to?: string; page: number }) {
    return this.tenantDb.withTenant(async (tx) => {
      const r = await this.rangeOf(tx, actor, q.from, q.to);
      const rows = await tx.$queryRaw<
        Array<Record<string, bigint | number | string | Date | null>>
      >`WITH s AS (
          SELECT (created_at AT TIME ZONE ${r.zone})::date AS d, count(*)::int AS bills,
                 sum(mrp_total_paise) AS mrp, sum(discount_paise) AS discount, sum(taxable_paise) AS taxable,
                 sum(gst_paise) AS gst, sum(round_off_paise) AS round_off, sum(total_paise) AS total
            FROM pharmacy_sales
           WHERE tenant_id = ${actor.tenantId} AND branch_id = ${actor.branchId} AND ${this.day('created_at', r)}
           GROUP BY 1),
        ret AS (
          SELECT (created_at AT TIME ZONE ${r.zone})::date AS d, count(*)::int AS returns, sum(total_paise) AS returned
            FROM pharmacy_returns
           WHERE tenant_id = ${actor.tenantId} AND branch_id = ${actor.branchId} AND ${this.day('created_at', r)}
           GROUP BY 1),
        j AS (
          SELECT coalesce(s.d, ret.d) AS d, coalesce(s.bills, 0) AS bills, coalesce(s.mrp, 0) AS mrp,
                 coalesce(s.discount, 0) AS discount, coalesce(s.taxable, 0) AS taxable, coalesce(s.gst, 0) AS gst,
                 coalesce(s.round_off, 0) AS round_off, coalesce(s.total, 0) AS total,
                 coalesce(ret.returns, 0) AS returns, coalesce(ret.returned, 0) AS returned
            FROM s FULL JOIN ret ON ret.d = s.d)
        SELECT d::text AS day, bills, mrp, discount, taxable, gst, round_off AS "roundOff", total, returns, returned,
               (count(*) OVER ())::int AS days,
               sum(bills) OVER ()::bigint AS "tBills", sum(mrp) OVER () AS "tMrp", sum(discount) OVER () AS "tDiscount",
               sum(taxable) OVER () AS "tTaxable", sum(gst) OVER () AS "tGst", sum(round_off) OVER () AS "tRoundOff",
               sum(total) OVER () AS "tTotal", sum(returns) OVER ()::bigint AS "tReturns", sum(returned) OVER () AS "tReturned"
          FROM j ORDER BY d DESC
         LIMIT ${DAYS_PER_PAGE} OFFSET ${(q.page - 1) * DAYS_PER_PAGE}`;
      const t = rows[0];
      return {
        from: r.from,
        to: r.to,
        page: q.page,
        pageSize: DAYS_PER_PAGE,
        days: n(t?.days as number),
        totals: {
          bills: n(t?.tBills as bigint),
          mrpPaise: n(t?.tMrp as bigint),
          discountPaise: n(t?.tDiscount as bigint),
          taxablePaise: n(t?.tTaxable as bigint),
          gstPaise: n(t?.tGst as bigint),
          roundOffPaise: n(t?.tRoundOff as bigint),
          totalPaise: n(t?.tTotal as bigint),
          returns: n(t?.tReturns as bigint),
          returnedPaise: n(t?.tReturned as bigint),
          netPaise: n(t?.tTotal as bigint) - n(t?.tReturned as bigint),
        },
        items: rows.map((x) => ({
          day: x.day as string,
          bills: n(x.bills as number),
          mrpPaise: n(x.mrp as bigint),
          discountPaise: n(x.discount as bigint),
          taxablePaise: n(x.taxable as bigint),
          gstPaise: n(x.gst as bigint),
          roundOffPaise: n(x.roundOff as bigint),
          totalPaise: n(x.total as bigint),
          returns: n(x.returns as number),
          returnedPaise: n(x.returned as bigint),
          netPaise: n(x.total as bigint) - n(x.returned as bigint),
        })),
      };
    });
  }

  /** Money taken and paid back per payment mode (dues payments are in "taken"; shown apart). */
  async byPaymentMode(actor: PharmacyActor, q: { from?: string; to?: string }) {
    return this.tenantDb.withTenant(async (tx) => {
      const r = await this.rangeOf(tx, actor, q.from, q.to);
      const rows = await tx.$queryRaw<
        Array<{ modeId: string; name: string; sales: bigint; dues: bigint; refunds: bigint }>
      >`
        SELECT m.id AS "modeId", m.name,
               coalesce(sum(p.amount_paise) FILTER (WHERE p.due_receipt_id IS NULL), 0) AS sales,
               coalesce(sum(p.amount_paise) FILTER (WHERE p.due_receipt_id IS NOT NULL), 0) AS dues,
               0::bigint AS refunds
          FROM payment_modes m
          LEFT JOIN pharmacy_sale_payments p ON p.tenant_id = m.tenant_id AND p.payment_mode_id = m.id
               AND p.branch_id = ${actor.branchId} AND ${this.day('p.paid_at', r)}
         WHERE m.tenant_id = ${actor.tenantId}
         GROUP BY m.id, m.name`;
      const refunds = await tx.$queryRaw<Array<{ modeId: string; amount: bigint }>>`
        SELECT payment_mode_id AS "modeId", sum(amount_paise) AS amount FROM pharmacy_return_refunds
         WHERE tenant_id = ${actor.tenantId} AND branch_id = ${actor.branchId} AND ${this.day('created_at', r)}
         GROUP BY 1`;
      const items = rows
        .map((x) => {
          const refunded = n(refunds.find((f) => f.modeId === x.modeId)?.amount);
          return {
            paymentModeId: x.modeId,
            name: x.name,
            salesPaise: n(x.sales),
            duesPaise: n(x.dues),
            refundsPaise: refunded,
            netPaise: n(x.sales) + n(x.dues) - refunded,
          };
        })
        .filter((x) => x.salesPaise || x.duesPaise || x.refundsPaise)
        .sort((a, b) => a.name.localeCompare(b.name));
      return {
        from: r.from,
        to: r.to,
        items,
        totals: {
          salesPaise: items.reduce((s, x) => s + x.salesPaise, 0),
          duesPaise: items.reduce((s, x) => s + x.duesPaise, 0),
          refundsPaise: items.reduce((s, x) => s + x.refundsPaise, 0),
          netPaise: items.reduce((s, x) => s + x.netPaise, 0),
        },
      };
    });
  }

  /** GST by rate for filing: taxable value and tax of the bills of the period, less the credit notes of the period. Intra-state: CGST and SGST are halves. */
  async gstSummary(actor: PharmacyActor, q: { from?: string; to?: string }) {
    return this.tenantDb.withTenant(async (tx) => {
      const r = await this.rangeOf(tx, actor, q.from, q.to);
      const sold = await tx.$queryRaw<Array<{ rate: number; taxable: bigint; gst: bigint }>>`
        SELECT l.gst_rate_bp AS rate, sum(l.taxable_paise) AS taxable, sum(l.gst_paise) AS gst
          FROM pharmacy_sale_lines l JOIN pharmacy_sales s ON s.tenant_id = l.tenant_id AND s.id = l.sale_id
         WHERE s.tenant_id = ${actor.tenantId} AND s.branch_id = ${actor.branchId} AND ${this.day('s.created_at', r)}
         GROUP BY 1`;
      const back = await tx.$queryRaw<Array<{ rate: number; taxable: bigint; gst: bigint }>>`
        SELECT sl.gst_rate_bp AS rate, sum(rl.taxable_paise) AS taxable, sum(rl.gst_paise) AS gst
          FROM pharmacy_return_lines rl
          JOIN pharmacy_returns r ON r.tenant_id = rl.tenant_id AND r.id = rl.return_id
          JOIN pharmacy_sale_lines sl ON sl.tenant_id = rl.tenant_id AND sl.id = rl.sale_line_id
         WHERE r.tenant_id = ${actor.tenantId} AND r.branch_id = ${actor.branchId} AND ${this.day('r.created_at', r)}
         GROUP BY 1`;
      const roundOff = await tx.$queryRaw<Array<{ total: bigint | null }>>`
        SELECT sum(round_off_paise) AS total FROM pharmacy_sales
         WHERE tenant_id = ${actor.tenantId} AND branch_id = ${actor.branchId} AND ${this.day('created_at', r)}`;
      const rates = [...new Set([...sold.map((x) => x.rate), ...back.map((x) => x.rate)])].sort(
        (a, b) => a - b,
      );
      const items = rates.map((rate) => {
        const s = sold.find((x) => x.rate === rate);
        const b = back.find((x) => x.rate === rate);
        const taxable = n(s?.taxable) - n(b?.taxable);
        const gst = n(s?.gst) - n(b?.gst);
        const cgst = Math.ceil(gst / 2);
        return {
          gstRateBp: rate,
          soldTaxablePaise: n(s?.taxable),
          soldGstPaise: n(s?.gst),
          returnedTaxablePaise: n(b?.taxable),
          returnedGstPaise: n(b?.gst),
          taxablePaise: taxable,
          gstPaise: gst,
          cgstPaise: cgst,
          sgstPaise: gst - cgst,
        };
      });
      const sum = (k: 'taxablePaise' | 'gstPaise' | 'cgstPaise' | 'sgstPaise') =>
        items.reduce((x, i) => x + i[k], 0);
      return {
        from: r.from,
        to: r.to,
        items,
        totals: {
          taxablePaise: sum('taxablePaise'),
          gstPaise: sum('gstPaise'),
          cgstPaise: sum('cgstPaise'),
          sgstPaise: sum('sgstPaise'),
          roundOffPaise: n(roundOff[0]?.total),
        },
      };
    });
  }

  async gstSummaryXlsx(actor: PharmacyActor, q: { from?: string; to?: string }): Promise<Buffer> {
    const data = await this.gstSummary(actor, q);
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('GST summary');
    sheet.columns = [
      { header: 'GST rate %', key: 'rate', width: 12 },
      { header: 'Taxable value', key: 'taxable', width: 16 },
      { header: 'CGST', key: 'cgst', width: 14 },
      { header: 'SGST', key: 'sgst', width: 14 },
      { header: 'Total GST', key: 'gst', width: 14 },
      { header: 'Sold taxable', key: 'soldTaxable', width: 16 },
      { header: 'Credit notes taxable', key: 'retTaxable', width: 20 },
    ];
    sheet.getRow(1).font = { bold: true };
    const rs = (p: number) => p / 100;
    for (const i of data.items) {
      sheet.addRow({
        rate: i.gstRateBp / 100,
        taxable: rs(i.taxablePaise),
        cgst: rs(i.cgstPaise),
        sgst: rs(i.sgstPaise),
        gst: rs(i.gstPaise),
        soldTaxable: rs(i.soldTaxablePaise),
        retTaxable: rs(i.returnedTaxablePaise),
      });
    }
    sheet.addRow({
      rate: 'Total',
      taxable: rs(data.totals.taxablePaise),
      cgst: rs(data.totals.cgstPaise),
      sgst: rs(data.totals.sgstPaise),
      gst: rs(data.totals.gstPaise),
    });
    sheet.addRow({ rate: `Period ${data.from} to ${data.to}` });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  // ------------------------------------------------------------------------------------ lists

  async returnsReport(actor: PharmacyActor, q: { from?: string; to?: string; page: number }) {
    return this.tenantDb.withTenant(async (tx) => {
      const r = await this.rangeOf(tx, actor, q.from, q.to);
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          creditNoteNumber: string;
          saleNumber: string;
          reason: string;
          createdAt: Date;
          total: number;
          refund: number;
          due: number;
          tTotal: bigint;
          tRefund: bigint;
          count: number;
        }>
      >`
        SELECT r.id, r.credit_note_number AS "creditNoteNumber", s.sale_number AS "saleNumber", r.reason, r.created_at AS "createdAt",
               r.total_paise AS total, r.refund_paise AS refund, r.due_reduction_paise AS due,
               sum(r.total_paise) OVER () AS "tTotal", sum(r.refund_paise) OVER () AS "tRefund", (count(*) OVER ())::int AS count
          FROM pharmacy_returns r JOIN pharmacy_sales s ON s.tenant_id = r.tenant_id AND s.id = r.sale_id
         WHERE r.tenant_id = ${actor.tenantId} AND r.branch_id = ${actor.branchId} AND ${this.day('r.created_at', r)}
         ORDER BY r.created_at DESC, r.id DESC LIMIT ${PAGE} OFFSET ${(q.page - 1) * PAGE}`;
      return {
        from: r.from,
        to: r.to,
        page: q.page,
        pageSize: PAGE,
        total: n(rows[0]?.count),
        totals: { totalPaise: n(rows[0]?.tTotal), refundPaise: n(rows[0]?.tRefund) },
        items: rows.map((x) => ({
          id: x.id,
          creditNoteNumber: x.creditNoteNumber,
          saleNumber: x.saleNumber,
          reason: x.reason,
          createdAt: x.createdAt.toISOString(),
          totalPaise: x.total,
          refundPaise: x.refund,
          dueReductionPaise: x.due,
        })),
      };
    });
  }

  /** Bills that carried a discount: an offer's name or the reason typed, per bill. */
  async discountsReport(actor: PharmacyActor, q: { from?: string; to?: string; page: number }) {
    return this.tenantDb.withTenant(async (tx) => {
      const r = await this.rangeOf(tx, actor, q.from, q.to);
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          saleNumber: string;
          createdAt: Date;
          discount: number;
          offer: string | null;
          reasons: string | null;
          user: string | null;
          tDiscount: bigint;
          count: number;
        }>
      >`
        SELECT s.id, s.sale_number AS "saleNumber", s.created_at AS "createdAt", s.discount_paise AS discount,
               (SELECT o.name FROM pharmacy_offer_redemptions x JOIN pharmacy_offers o ON o.tenant_id = x.tenant_id AND o.id = x.offer_id
                 WHERE x.tenant_id = s.tenant_id AND x.sale_id = s.id) AS offer,
               (SELECT string_agg(DISTINCT l.discount_reason, '; ') FROM pharmacy_sale_lines l
                 WHERE l.tenant_id = s.tenant_id AND l.sale_id = s.id AND l.discount_reason IS NOT NULL) AS reasons,
               u.display_name AS "user", sum(s.discount_paise) OVER () AS "tDiscount", (count(*) OVER ())::int AS count
          FROM pharmacy_sales s LEFT JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.billed_by
         WHERE s.tenant_id = ${actor.tenantId} AND s.branch_id = ${actor.branchId} AND s.discount_paise > 0 AND ${this.day('s.created_at', r)}
         ORDER BY s.created_at DESC, s.id DESC LIMIT ${PAGE} OFFSET ${(q.page - 1) * PAGE}`;
      return {
        from: r.from,
        to: r.to,
        page: q.page,
        pageSize: PAGE,
        total: n(rows[0]?.count),
        totals: { discountPaise: n(rows[0]?.tDiscount) },
        items: rows.map((x) => ({
          saleId: x.id,
          saleNumber: x.saleNumber,
          createdAt: x.createdAt.toISOString(),
          discountPaise: x.discount,
          offerName: x.offer,
          reasons: x.reasons,
          billedBy: x.user,
        })),
      };
    });
  }

  /** Every price changed at the counter: original price, new price, reason and who did it. */
  async priceChanges(actor: PharmacyActor, q: { from?: string; to?: string; page: number }) {
    return this.tenantDb.withTenant(async (tx) => {
      const r = await this.rangeOf(tx, actor, q.from, q.to);
      const rows = await tx.$queryRaw<
        Array<{
          saleId: string;
          saleNumber: string;
          createdAt: Date;
          medicine: string;
          unit: string;
          quantity: number;
          original: number;
          entered: number;
          reason: string;
          user: string | null;
          count: number;
        }>
      >`
        SELECT s.id AS "saleId", s.sale_number AS "saleNumber", s.created_at AS "createdAt", l.medicine_name AS medicine,
               l.unit_level AS unit, l.quantity_entered AS quantity, l.original_unit_price_paise AS original,
               l.entered_unit_price_paise AS entered, l.price_change_reason AS reason, u.display_name AS "user",
               (count(*) OVER ())::int AS count
          FROM pharmacy_sale_lines l
          JOIN pharmacy_sales s ON s.tenant_id = l.tenant_id AND s.id = l.sale_id
          LEFT JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.billed_by
         WHERE s.tenant_id = ${actor.tenantId} AND s.branch_id = ${actor.branchId} AND l.price_changed AND ${this.day('s.created_at', r)}
         ORDER BY s.created_at DESC, l.id DESC LIMIT ${PAGE} OFFSET ${(q.page - 1) * PAGE}`;
      return {
        from: r.from,
        to: r.to,
        page: q.page,
        pageSize: PAGE,
        total: n(rows[0]?.count),
        items: rows.map((x) => ({
          saleId: x.saleId,
          saleNumber: x.saleNumber,
          createdAt: x.createdAt.toISOString(),
          medicineName: x.medicine,
          unit: x.unit,
          quantity: x.quantity,
          originalUnitPricePaise: x.original,
          newUnitPricePaise: x.entered,
          reason: x.reason,
          changedBy: x.user,
        })),
      };
    });
  }

  /** The Schedule H1 and X (narcotic) register, with dates, patient, prescriber and bill. */
  async register(actor: PharmacyActor, q: { from?: string; to?: string; page: number }) {
    return this.tenantDb.withTenant(async (tx) => {
      const r = await this.rangeOf(tx, actor, q.from, q.to);
      const rows = await tx.$queryRaw<Array<Record<string, string | number | Date | null>>>`
        SELECT g.id, g.created_at AS "createdAt", g.schedule::text AS schedule, m.name AS medicine, l.batch_number AS batch,
               g.quantity_units AS units, g.patient_name AS "patientName", g.patient_age AS "patientAge",
               g.patient_address AS "patientAddress", g.patient_phone AS "patientPhone", g.prescriber_name AS "prescriberName",
               g.prescriber_reg_no AS "prescriberRegNo", g.rx_date::text AS "rxDate", s.sale_number AS "saleNumber",
               (count(*) OVER ())::int AS count
          FROM pharmacy_schedule_register g
          JOIN pharmacy_sales s ON s.tenant_id = g.tenant_id AND s.id = g.sale_id
          JOIN pharmacy_sale_lines l ON l.tenant_id = g.tenant_id AND l.id = g.sale_line_id
          JOIN medicines m ON m.tenant_id = g.tenant_id AND m.id = g.medicine_id
         WHERE g.tenant_id = ${actor.tenantId} AND g.branch_id = ${actor.branchId} AND ${this.day('g.created_at', r)}
         ORDER BY g.created_at DESC, g.id DESC LIMIT ${PAGE} OFFSET ${(q.page - 1) * PAGE}`;
      return {
        from: r.from,
        to: r.to,
        page: q.page,
        pageSize: PAGE,
        total: n(rows[0]?.count as number),
        items: rows.map(({ count: _c, createdAt, ...x }) => ({
          ...x,
          createdAt: (createdAt as Date).toISOString(),
        })),
      };
    });
  }

  /** What is on the shelf of this branch, at cost and at MRP, with expired stock apart. Per medicine, biggest first. */
  async stockValue(actor: PharmacyActor, q: { page: number }) {
    return this.tenantDb.withTenant(async (tx) => {
      const today = hospitalToday(this.clock.now(), await hospitalZone(tx, actor.tenantId));
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          name: string;
          units: bigint;
          cost: bigint;
          mrp: bigint;
          expiredCost: bigint;
          tCost: bigint;
          tMrp: bigint;
          tExpired: bigint;
          count: number;
        }>
      >`
        WITH v AS (
          SELECT m.id, m.name, sum(b.quantity_on_hand) AS units,
                 sum(round(b.quantity_on_hand::numeric * b.cost_per_pack_paise / b.units_per_pack))::bigint AS cost,
                 sum(round(b.quantity_on_hand::numeric * b.mrp_per_pack_paise / b.units_per_pack))::bigint AS mrp,
                 coalesce(sum(round(b.quantity_on_hand::numeric * b.cost_per_pack_paise / b.units_per_pack))
                          FILTER (WHERE b.expiry_date < ${today}::date), 0)::bigint AS "expiredCost"
            FROM pharmacy_stock_batches b JOIN medicines m ON m.tenant_id = b.tenant_id AND m.id = b.medicine_id
           WHERE b.tenant_id = ${actor.tenantId} AND b.branch_id = ${actor.branchId} AND b.quantity_on_hand > 0
           GROUP BY m.id, m.name)
        SELECT *, sum(cost) OVER () AS "tCost", sum(mrp) OVER () AS "tMrp", sum("expiredCost") OVER () AS "tExpired", (count(*) OVER ())::int AS count
          FROM v ORDER BY cost DESC, name, id LIMIT ${PAGE} OFFSET ${(q.page - 1) * PAGE}`;
      // Negative stock (sold before the goods were entered) is NOT part of the value above: it is counted here.
      const negative = await tx.$queryRaw<Array<{ medicines: number; units: bigint }>>`
        SELECT count(DISTINCT b.medicine_id)::int AS medicines, coalesce(-sum(b.quantity_on_hand), 0)::bigint AS units
          FROM pharmacy_stock_batches b
         WHERE b.tenant_id = ${actor.tenantId} AND b.branch_id = ${actor.branchId} AND b.quantity_on_hand < 0`;
      return {
        today,
        page: q.page,
        pageSize: PAGE,
        total: n(rows[0]?.count),
        negative: { medicines: negative[0]?.medicines ?? 0, units: n(negative[0]?.units) },
        totals: {
          costPaise: n(rows[0]?.tCost),
          mrpPaise: n(rows[0]?.tMrp),
          expiredCostPaise: n(rows[0]?.tExpired),
        },
        items: rows.map((x) => ({
          medicineId: x.id,
          name: x.name,
          units: n(x.units),
          costPaise: n(x.cost),
          mrpPaise: n(x.mrp),
          expiredCostPaise: n(x.expiredCost),
        })),
      };
    });
  }

  // ------------------------------------------------------------------------------------ home

  /** The numbers on the Pharmacy home. Each block only for a person who may see it; no figure is ever made up. */
  async home(actor: PharmacyActor) {
    const can = (code: string) => this.access.can(code, actor.branchId, PHARMACY_MODULE_CODE);
    const [sales, stock, masters, settle, shiftUse, shiftReview] = await Promise.all([
      can(P.salesRead),
      can(P.stockRead),
      can(P.mastersRead),
      can(P.creditSettle),
      can(P.shiftUse),
      can(P.shiftReview),
    ]);
    return this.tenantDb.withTenant(async (tx) => {
      const zone = await hospitalZone(tx, actor.tenantId);
      const today = hospitalToday(this.clock.now(), zone);
      const out: Record<string, unknown> = { today };
      if (sales) {
        const r = { from: today, to: today, zone };
        const [t] = await tx.$queryRaw<Array<{ bills: number; total: bigint | null }>>`
          SELECT count(*)::int AS bills, sum(total_paise) AS total FROM pharmacy_sales
           WHERE tenant_id = ${actor.tenantId} AND branch_id = ${actor.branchId} AND ${this.day('created_at', r)}`;
        const [ret] = await tx.$queryRaw<Array<{ total: bigint | null }>>`
          SELECT sum(total_paise) AS total FROM pharmacy_returns
           WHERE tenant_id = ${actor.tenantId} AND branch_id = ${actor.branchId} AND ${this.day('created_at', r)}`;
        out.sales = { bills: t?.bills ?? 0, totalPaise: n(t?.total), returnedPaise: n(ret?.total) };
      }
      if (sales || settle) {
        const [d] = await tx.$queryRaw<Array<{ customers: number; due: bigint | null }>>`
          SELECT count(DISTINCT customer_id)::int AS customers,
                 sum((total_paise - reversed_paise) - (paid_paise - refunded_paise)) AS due
            FROM pharmacy_sales WHERE tenant_id = ${actor.tenantId} AND branch_id = ${actor.branchId}
             AND customer_id IS NOT NULL AND (total_paise - reversed_paise) - (paid_paise - refunded_paise) > 0`;
        out.dues = { customers: d?.customers ?? 0, duePaise: n(d?.due) };
      }
      if (stock) {
        const [low] = await tx.$queryRaw<Array<{ n: number }>>`
          SELECT count(*)::int AS n FROM (
            SELECT m.id FROM medicines m
              LEFT JOIN pharmacy_stock_batches b ON b.tenant_id = m.tenant_id AND b.medicine_id = m.id
                   AND b.branch_id = ${actor.branchId} AND b.expiry_date >= ${today}::date
             WHERE m.tenant_id = ${actor.tenantId} AND m.active AND m.reorder_level > 0
               AND NOT EXISTS (SELECT 1 FROM pharmacy_branch_medicines pb WHERE pb.tenant_id = m.tenant_id
                               AND pb.branch_id = ${actor.branchId} AND pb.medicine_id = m.id AND NOT pb.enabled)
             GROUP BY m.id, m.reorder_level HAVING coalesce(sum(b.quantity_on_hand), 0) <= m.reorder_level) x`;
        const settings = await tx.pharmacySettings.findUnique({
          where: { tenantId: actor.tenantId },
          select: { expiringSoonDays: true },
        });
        const soon = settings?.expiringSoonDays ?? 90;
        const [near] = await tx.$queryRaw<Array<{ n: number }>>`
          SELECT count(*)::int AS n FROM pharmacy_stock_batches
           WHERE tenant_id = ${actor.tenantId} AND branch_id = ${actor.branchId} AND quantity_on_hand > 0
             AND expiry_date <= (${today}::date + ${soon}::int)`;
        out.stock = { lowStock: low?.n ?? 0, nearExpiry: near?.n ?? 0, soonDays: soon };
      }
      if (masters) {
        out.missingGst = await tx.medicine.count({
          where: { tenantId: actor.tenantId, active: true, gstRateBp: null },
        });
      }
      if (shiftUse || shiftReview) {
        const mine = await tx.pharmacyShift.findFirst({
          where: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            userId: actor.userId,
            status: 'OPEN',
          },
          select: { id: true, openedAt: true },
        });
        out.myShift = mine ? { id: mine.id, openedAt: mine.openedAt.toISOString() } : null;
        if (shiftReview)
          out.openShifts = await tx.pharmacyShift.count({
            where: { tenantId: actor.tenantId, branchId: actor.branchId, status: 'OPEN' },
          });
      }
      return out;
    });
  }

  // ------------------------------------------------------------------------------------ day collection

  /**
   * Money taken at the counter in one hospital day, by person (Reports > Day collection and the dashboard cards).
   * Bills are grouped by who made them: what was paid at billing (cash, UPI, other) and what was left on credit; credit
   * notes by who made them. Money received later on dues and money refunded are shown apart (they move the drawer too).
   * One query set; nothing is computed in the browser.
   */
  async dayCollection(actor: PharmacyActor, q: { date?: string; userId?: string }) {
    return this.tenantDb.withTenant(async (tx) => {
      const r = await this.rangeOf(tx, actor, q.date, q.date);
      return this.collectionIn(tx, actor, r, q.userId);
    });
  }

  async dayCollectionXlsx(
    actor: PharmacyActor,
    q: { date?: string; userId?: string },
  ): Promise<Buffer> {
    const data = await this.dayCollection(actor, q);
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Day collection');
    sheet.columns = [
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Person', key: 'name', width: 26 },
      { header: 'Bills', key: 'bills', width: 8 },
      { header: 'Cash', key: 'cash', width: 14 },
      { header: 'UPI', key: 'upi', width: 14 },
      { header: 'Other modes', key: 'other', width: 14 },
      { header: 'On credit', key: 'credit', width: 14 },
      { header: 'Sold', key: 'sold', width: 14 },
      { header: 'Credit notes', key: 'returns', width: 12 },
      { header: 'Returns', key: 'returned', width: 14 },
      { header: 'Net', key: 'net', width: 14 },
    ];
    sheet.getRow(1).font = { bold: true };
    const rs = (p: number) => p / 100;
    for (const r of data.rows) {
      sheet.addRow({
        date: data.date,
        name: r.name,
        bills: r.bills,
        cash: rs(r.cashPaise),
        upi: rs(r.upiPaise),
        other: rs(r.otherPaise),
        credit: rs(r.creditPaise),
        sold: rs(r.soldPaise),
        returns: r.returns,
        returned: rs(r.returnedPaise),
        net: rs(r.netPaise),
      });
    }
    const t = data.totals;
    sheet.addRow({
      date: data.date,
      name: 'Total',
      bills: t.bills,
      cash: rs(t.cashPaise),
      upi: rs(t.upiPaise),
      other: rs(t.otherPaise),
      credit: rs(t.creditPaise),
      sold: rs(t.soldPaise),
      returns: t.returns,
      returned: rs(t.returnedPaise),
      net: rs(t.netPaise),
    }).font = { bold: true };
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  async collectionIn(tx: TenantTx, actor: PharmacyActor, r: Range, userId?: string) {
    const who = (col: string) =>
      userId ? Prisma.sql`AND ${Prisma.raw(col)} = ${userId}` : Prisma.empty;
    const [bills, returns, dues, refunds] = await Promise.all([
      tx.$queryRaw<
        Array<{
          userId: string;
          name: string;
          bills: number;
          sold: bigint;
          cash: bigint;
          upi: bigint;
          other: bigint;
        }>
      >`
        SELECT s.billed_by AS "userId", u.display_name AS name, count(*)::int AS bills,
               coalesce(sum(s.total_paise), 0) AS sold,
               coalesce(sum(pay.cash), 0) AS cash, coalesce(sum(pay.upi), 0) AS upi, coalesce(sum(pay.other), 0) AS other
          FROM pharmacy_sales s
          JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.billed_by
          LEFT JOIN LATERAL (
            SELECT coalesce(sum(p.amount_paise) FILTER (WHERE m.code = 'CASH'), 0) AS cash,
                   coalesce(sum(p.amount_paise) FILTER (WHERE m.code = 'UPI'), 0) AS upi,
                   coalesce(sum(p.amount_paise) FILTER (WHERE m.code NOT IN ('CASH', 'UPI')), 0) AS other
              FROM pharmacy_sale_payments p
              JOIN payment_modes m ON m.tenant_id = p.tenant_id AND m.id = p.payment_mode_id
             WHERE p.tenant_id = s.tenant_id AND p.sale_id = s.id AND p.due_receipt_id IS NULL) pay ON true
         WHERE s.tenant_id = ${actor.tenantId} AND s.branch_id = ${actor.branchId}
           AND ${this.day('s.created_at', r)} ${who('s.billed_by')}
         GROUP BY s.billed_by, u.display_name`,
      tx.$queryRaw<Array<{ userId: string; name: string; n: number; total: bigint }>>`
        SELECT x.created_by AS "userId", u.display_name AS name, count(*)::int AS n,
               coalesce(sum(x.total_paise), 0) AS total
          FROM pharmacy_returns x JOIN users u ON u.tenant_id = x.tenant_id AND u.id = x.created_by
         WHERE x.tenant_id = ${actor.tenantId} AND x.branch_id = ${actor.branchId}
           AND ${this.day('x.created_at', r)} ${who('x.created_by')}
         GROUP BY x.created_by, u.display_name`,
      tx.$queryRaw<Array<{ cash: bigint; upi: bigint; other: bigint }>>`
        SELECT coalesce(sum(p.amount_paise) FILTER (WHERE m.code = 'CASH'), 0) AS cash,
               coalesce(sum(p.amount_paise) FILTER (WHERE m.code = 'UPI'), 0) AS upi,
               coalesce(sum(p.amount_paise) FILTER (WHERE m.code NOT IN ('CASH', 'UPI')), 0) AS other
          FROM pharmacy_sale_payments p
          JOIN payment_modes m ON m.tenant_id = p.tenant_id AND m.id = p.payment_mode_id
         WHERE p.tenant_id = ${actor.tenantId} AND p.branch_id = ${actor.branchId}
           AND p.due_receipt_id IS NOT NULL AND ${this.day('p.paid_at', r)} ${who('p.received_by')}`,
      tx.$queryRaw<Array<{ cash: bigint; upi: bigint; other: bigint }>>`
        SELECT coalesce(sum(f.amount_paise) FILTER (WHERE m.code = 'CASH'), 0) AS cash,
               coalesce(sum(f.amount_paise) FILTER (WHERE m.code = 'UPI'), 0) AS upi,
               coalesce(sum(f.amount_paise) FILTER (WHERE m.code NOT IN ('CASH', 'UPI')), 0) AS other
          FROM pharmacy_return_refunds f
          JOIN payment_modes m ON m.tenant_id = f.tenant_id AND m.id = f.payment_mode_id
          JOIN pharmacy_returns x ON x.tenant_id = f.tenant_id AND x.id = f.return_id
         WHERE f.tenant_id = ${actor.tenantId} AND f.branch_id = ${actor.branchId}
           AND ${this.day('f.created_at', r)} ${who('x.created_by')}`,
    ]);
    type Row = {
      userId: string;
      name: string;
      bills: number;
      cashPaise: number;
      upiPaise: number;
      otherPaise: number;
      creditPaise: number;
      soldPaise: number;
      returns: number;
      returnedPaise: number;
      netPaise: number;
    };
    const byUser = new Map<string, Row>();
    const row = (id: string, name: string): Row => {
      let x = byUser.get(id);
      if (!x) {
        x = {
          userId: id,
          name,
          bills: 0,
          cashPaise: 0,
          upiPaise: 0,
          otherPaise: 0,
          creditPaise: 0,
          soldPaise: 0,
          returns: 0,
          returnedPaise: 0,
          netPaise: 0,
        };
        byUser.set(id, x);
      }
      return x;
    };
    for (const b of bills) {
      const x = row(b.userId, b.name);
      x.bills = b.bills;
      x.soldPaise = n(b.sold);
      x.cashPaise = n(b.cash);
      x.upiPaise = n(b.upi);
      x.otherPaise = n(b.other);
      x.creditPaise = x.soldPaise - x.cashPaise - x.upiPaise - x.otherPaise;
    }
    for (const x of returns) {
      const y = row(x.userId, x.name);
      y.returns = x.n;
      y.returnedPaise = n(x.total);
    }
    const rows = [...byUser.values()]
      .map((x) => ({ ...x, netPaise: x.soldPaise - x.returnedPaise }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId));
    const sum = (key: keyof Row) => rows.reduce((t, x) => t + (x[key] as number), 0);
    return {
      date: r.from,
      rows,
      totals: {
        bills: sum('bills'),
        cashPaise: sum('cashPaise'),
        upiPaise: sum('upiPaise'),
        otherPaise: sum('otherPaise'),
        creditPaise: sum('creditPaise'),
        soldPaise: sum('soldPaise'),
        returns: sum('returns'),
        returnedPaise: sum('returnedPaise'),
        netPaise: sum('netPaise'),
      },
      // money that moves the drawer or the bank on top of the bills of the day
      later: {
        duesCashPaise: n(dues[0]?.cash),
        duesUpiPaise: n(dues[0]?.upi),
        duesOtherPaise: n(dues[0]?.other),
        refundCashPaise: n(refunds[0]?.cash),
        refundUpiPaise: n(refunds[0]?.upi),
        refundOtherPaise: n(refunds[0]?.other),
      },
    };
  }
}
