import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { Prisma } from '../../generated/prisma';
import { financialYearOf, hospitalToday, hospitalZone } from '../pharmacy-stock/engine/stock-time';
import {
  PharmacyErrorCode,
  conflict,
  invalid,
  notFound,
  parsed,
  pharmacyError,
} from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';
import { PharmacyNumbering } from './pharmacy-numbering';
import { shiftForMoney } from './pharmacy-shift-scope';
import {
  parseCustomerCreate,
  parseCustomerPatch,
  parseSettle,
  type SettleInput,
} from './pharmacy-credit.rules';

const PAGE = 25;
const DUE = Prisma.sql`((s.total_paise - s.reversed_paise) - (s.paid_paise - s.refunded_paise))`;
export const CREDIT_AUDIT = {
  customer: { action: 'PHARMACY_CUSTOMER_CHANGE', entityType: 'pharmacy_customers' },
  settle: { action: 'PHARMACY_DUES_SETTLE', entityType: 'pharmacy_due_receipts' },
} as const;

/** Pharmacy Part 12: customers, credit, dues and the receipts for money taken against dues. */
@Injectable()
export class PharmacyCreditService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly numbering: PharmacyNumbering,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async audit(
    tx: TenantTx,
    actor: PharmacyActor,
    what: { action: string; entityType: string },
    id: string,
    reason: string,
    metadata: Record<string, string | number | boolean>,
  ) {
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        branchId: actor.branchId,
        action: what.action,
        entityType: what.entityType,
        entityId: id,
        reason,
        metadata,
      },
    });
  }

  private async outstanding(tx: TenantTx, tenantId: string, customerId: string): Promise<number> {
    const rows = await tx.$queryRaw<Array<{ due: bigint | null }>>`SELECT sum(${DUE}) AS due
      FROM pharmacy_sales s WHERE s.tenant_id = ${tenantId} AND s.customer_id = ${customerId}`;
    return Number(rows[0]?.due ?? 0);
  }

  private async view(tx: TenantTx, tenantId: string, id: string) {
    const c = await tx.pharmacyCustomer.findFirstOrThrow({ where: { tenantId, id } });
    const settings = await tx.pharmacySettings.findUnique({
      where: { tenantId },
      select: { creditLimitDefaultPaise: true },
    });
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      customerType: c.customerType,
      patientId: c.patientId,
      staffUserId: c.staffUserId,
      ipdRef: c.ipdRef,
      creditAllowed: c.creditAllowed,
      creditLimitPaise: c.creditLimitPaise,
      effectiveCreditLimitPaise: c.creditAllowed
        ? (c.creditLimitPaise ?? settings?.creditLimitDefaultPaise ?? null)
        : null,
      active: c.active,
      outstandingPaise: await this.outstanding(tx, tenantId, c.id),
    };
  }

  // ------------------------------------------------------------------------------------ customers

  async createCustomer(actor: PharmacyActor, body: unknown) {
    const input = parsed(() => parseCustomerCreate(body));
    return this.tenantDb.withTenant(async (tx) => {
      if (input.customerType === 'STAFF') {
        const u = await tx.user.findFirst({
          where: { tenantId: actor.tenantId, id: input.staffUserId! },
          select: { isActive: true },
        });
        if (!u) return invalid('staffUserId', 'STAFF_NOT_FOUND');
        if (!u.isActive) return invalid('staffUserId', 'STAFF_INACTIVE');
        if (
          await tx.pharmacyCustomer.findFirst({
            where: { tenantId: actor.tenantId, staffUserId: input.staffUserId },
            select: { id: true },
          })
        ) {
          return conflict('CUSTOMER_EXISTS');
        }
      }
      if (input.customerType === 'OPD_PATIENT') {
        if (
          !(await tx.patient.findFirst({
            where: { tenantId: actor.tenantId, id: input.patientId! },
            select: { id: true },
          }))
        ) {
          return invalid('patientId', 'PATIENT_NOT_FOUND');
        }
        if (
          await tx.pharmacyCustomer.findFirst({
            where: { tenantId: actor.tenantId, patientId: input.patientId },
            select: { id: true },
          })
        ) {
          return conflict('CUSTOMER_EXISTS');
        }
      }
      if (input.customerType === 'WALK_IN' && input.phone) {
        if (
          await tx.pharmacyCustomer.findFirst({
            where: { tenantId: actor.tenantId, phone: input.phone, customerType: 'WALK_IN' },
            select: { id: true },
          })
        ) {
          return conflict('CUSTOMER_EXISTS');
        }
      }
      if (
        (input.creditAllowed || input.creditLimitPaise !== null) &&
        input.customerType !== 'STAFF' &&
        input.customerType !== 'IPD'
      ) {
        return conflict('CREDIT_TYPE_NOT_ALLOWED');
      }
      const row = await tx.pharmacyCustomer.create({
        data: { ...input, tenantId: actor.tenantId, createdBy: actor.userId },
      });
      await this.audit(tx, actor, CREDIT_AUDIT.customer, row.id, 'Pharmacy customer added', {
        type: row.customerType,
        creditAllowed: row.creditAllowed,
      });
      return this.view(tx, actor.tenantId, row.id);
    });
  }

  async patchCustomer(actor: PharmacyActor, id: string, body: unknown) {
    const patch = parsed(() => parseCustomerPatch(body));
    return this.tenantDb.withTenant(async (tx) => {
      const c = await tx.pharmacyCustomer.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!c) return notFound();
      if (patch.creditAllowed === true && c.customerType !== 'STAFF' && c.customerType !== 'IPD') {
        return conflict('CREDIT_TYPE_NOT_ALLOWED');
      }
      if (patch.ipdRef === null && c.customerType === 'IPD')
        return invalid('ipdRef', 'IPD_REF_REQUIRED');
      if (patch.ipdRef !== undefined && c.customerType !== 'IPD')
        return invalid('ipdRef', 'NOT_FOR_TYPE');
      if (
        patch.creditLimitPaise !== undefined &&
        patch.creditLimitPaise !== null &&
        !(patch.creditAllowed ?? c.creditAllowed)
      ) {
        return conflict('CREDIT_TYPE_NOT_ALLOWED');
      }
      await tx.pharmacyCustomer.update({ where: { id }, data: patch });
      await this.audit(tx, actor, CREDIT_AUDIT.customer, id, 'Pharmacy customer changed', {
        fields: Object.keys(patch).join(','),
      });
      return this.view(tx, actor.tenantId, id);
    });
  }

  async getCustomer(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      if (
        !(await tx.pharmacyCustomer.findFirst({
          where: { tenantId: actor.tenantId, id },
          select: { id: true },
        }))
      )
        return notFound();
      return this.view(tx, actor.tenantId, id);
    });
  }

  async listCustomers(
    actor: PharmacyActor,
    q: { q?: string; type?: string; credit?: string; page: number },
  ) {
    return this.tenantDb.withTenant(async (tx) => {
      const where: Prisma.PharmacyCustomerWhereInput = {
        tenantId: actor.tenantId,
        ...(q.q
          ? {
              OR: [
                { name: { contains: q.q.slice(0, 60), mode: 'insensitive' } },
                { phone: { contains: q.q.slice(0, 20) } },
              ],
            }
          : {}),
        ...(q.type && ['WALK_IN', 'OPD_PATIENT', 'STAFF', 'IPD'].includes(q.type)
          ? { customerType: q.type }
          : {}),
        ...(q.credit === 'yes' ? { creditAllowed: true } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.pharmacyCustomer.count({ where }),
        tx.pharmacyCustomer.findMany({
          where,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip: (q.page - 1) * PAGE,
          take: PAGE,
        }),
      ]);
      return {
        page: q.page,
        pageSize: PAGE,
        total,
        items: rows.map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          customerType: c.customerType,
          creditAllowed: c.creditAllowed,
          creditLimitPaise: c.creditLimitPaise,
          active: c.active,
        })),
      };
    });
  }

  /**
   * Staff to pick as a STAFF customer: name and staff code only (never an email or phone), active people with access to
   * this branch, hidden Indigo users left out. Needs pharmacy.customers.write, not the staff-list right.
   */
  async searchStaff(actor: PharmacyActor, q: string | undefined) {
    const term = (q ?? '').trim().slice(0, 60);
    if (term.length < 2) return { items: [] };
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await tx.user.findMany({
        where: {
          tenantId: actor.tenantId,
          isActive: true,
          indigoHqUserId: null,
          userBranches: { some: { isActive: true, branchId: actor.branchId } },
          OR: [
            { displayName: { contains: term, mode: 'insensitive' } },
            { code: { contains: term, mode: 'insensitive' } },
          ],
        },
        orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
        take: 10,
        select: { id: true, displayName: true, code: true },
      });
      return { items: rows.map((u) => ({ id: u.id, name: u.displayName, code: u.code })) };
    });
  }

  // ------------------------------------------------------------------------------------ dues

  /** Customers who owe this branch money, biggest first, with how old the money is. */
  async dues(actor: PharmacyActor, page: number) {
    const now = this.clock.now();
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          name: string;
          phone: string | null;
          customerType: string;
          duePaise: bigint;
          bills: number;
          oldest: Date;
          d30: bigint;
          d60: bigint;
          d60plus: bigint;
          total: number;
        }>
      >`
        SELECT c.id, c.name, c.phone, c.customer_type AS "customerType",
               sum(x.due) AS "duePaise", count(*)::int AS bills, min(x.created_at) AS oldest,
               coalesce(sum(x.due) FILTER (WHERE ${now}::timestamptz - x.created_at <= interval '30 days'), 0) AS d30,
               coalesce(sum(x.due) FILTER (WHERE ${now}::timestamptz - x.created_at > interval '30 days'
                                            AND ${now}::timestamptz - x.created_at <= interval '60 days'), 0) AS d60,
               coalesce(sum(x.due) FILTER (WHERE ${now}::timestamptz - x.created_at > interval '60 days'), 0) AS d60plus,
               (count(*) OVER ())::int AS total
          FROM (SELECT s.customer_id, s.created_at, ${DUE} AS due
                  FROM pharmacy_sales s
                 WHERE s.tenant_id = ${actor.tenantId} AND s.branch_id = ${actor.branchId} AND s.customer_id IS NOT NULL) x
          JOIN pharmacy_customers c ON c.tenant_id = ${actor.tenantId} AND c.id = x.customer_id
         WHERE x.due > 0
         GROUP BY c.id
         ORDER BY sum(x.due) DESC, c.name, c.id
         LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`;
      return {
        page,
        pageSize: PAGE,
        total: rows[0]?.total ?? 0,
        items: rows.map((r) => ({
          customerId: r.id,
          name: r.name,
          phone: r.phone,
          customerType: r.customerType,
          duePaise: Number(r.duePaise),
          bills: r.bills,
          oldest: r.oldest.toISOString(),
          within30Paise: Number(r.d30),
          from31To60Paise: Number(r.d60),
          over60Paise: Number(r.d60plus),
        })),
      };
    });
  }

  async duesOf(actor: PharmacyActor, customerId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const customer = await tx.pharmacyCustomer.findFirst({
        where: { tenantId: actor.tenantId, id: customerId },
        select: { id: true },
      });
      if (!customer) return notFound();
      const bills = await tx.$queryRaw<
        Array<{
          id: string;
          saleNumber: string;
          createdAt: Date;
          totalPaise: number;
          duePaise: number;
        }>
      >`
        SELECT s.id, s.sale_number AS "saleNumber", s.created_at AS "createdAt", s.total_paise AS "totalPaise", ${DUE}::int AS "duePaise"
          FROM pharmacy_sales s
         WHERE s.tenant_id = ${actor.tenantId} AND s.branch_id = ${actor.branchId} AND s.customer_id = ${customerId} AND ${DUE} > 0
         ORDER BY s.created_at, s.id`;
      const receipts = await tx.pharmacyDueReceipt.findMany({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, customerId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, receiptNumber: true, totalPaise: true, createdAt: true },
      });
      return {
        customer: await this.view(tx, actor.tenantId, customerId),
        bills: bills.map((b) => ({ ...b, createdAt: b.createdAt.toISOString() })),
        receipts: receipts.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      };
    });
  }

  async settle(actor: PharmacyActor, body: unknown, headerKey: string | null) {
    const input = parsed(() => parseSettle(body));
    const key = headerKey ?? input.idempotencyKey;
    if (!key) return invalid('idempotencyKey', 'KEY_REQUIRED');
    if (key.length < C.keyMin || key.length > C.keyMax || /\s/.test(key))
      return invalid('idempotencyKey', 'KEY_INVALID');
    const { idempotencyKey: _k, ...rest } = input;
    const hash = createHash('sha256')
      .update(JSON.stringify({ branch: actor.branchId, ...rest }))
      .digest('hex');
    try {
      return await this.tenantDb.withTenant((tx) => this.settleIn(tx, actor, input, key, hash), {
        timeoutMs: 60_000,
      });
    } catch (error) {
      if ((error as { code?: string } | null)?.code === 'P2002') {
        return this.tenantDb.withTenant(async (tx) => {
          const row = await tx.pharmacyDueReceipt.findUnique({
            where: { tenantId_idempotencyKey: { tenantId: actor.tenantId, idempotencyKey: key } },
          });
          if (!row || row.requestHash !== hash || row.receivedBy !== actor.userId)
            return conflict('IDEMPOTENCY_KEY_REUSED');
          return { ...(await this.receiptView(tx, actor.tenantId, row.id)), replay: true };
        });
      }
      throw error;
    }
  }

  private async settleIn(
    tx: TenantTx,
    actor: PharmacyActor,
    input: SettleInput,
    key: string,
    hash: string,
  ) {
    const existing = await tx.pharmacyDueReceipt.findUnique({
      where: { tenantId_idempotencyKey: { tenantId: actor.tenantId, idempotencyKey: key } },
    });
    if (existing) {
      if (existing.requestHash !== hash || existing.receivedBy !== actor.userId)
        return conflict('IDEMPOTENCY_KEY_REUSED');
      return { ...(await this.receiptView(tx, actor.tenantId, existing.id)), replay: true };
    }
    const shiftId = await shiftForMoney(tx, actor);
    const customer = await tx.pharmacyCustomer.findFirst({
      where: { tenantId: actor.tenantId, id: input.customerId },
      select: { id: true },
    });
    if (!customer) return notFound();
    const profile = await this.numbering.requireProfile(tx, actor.tenantId, actor.branchId);
    // lock the customer's open bills (oldest first) so two settlements cannot take the same money twice
    const bills = await tx.$queryRaw<Array<{ id: string; due: number }>>`
      SELECT s.id, ${DUE}::int AS due FROM pharmacy_sales s
       WHERE s.tenant_id = ${actor.tenantId} AND s.branch_id = ${actor.branchId} AND s.customer_id = ${input.customerId}
         AND ${DUE} > 0
       ORDER BY s.created_at, s.id FOR UPDATE`;
    const totalDue = bills.reduce((n, b) => n + b.due, 0);
    const total = input.payments.reduce((n, p) => n + p.amountPaise, 0);
    if (total > totalDue) {
      throw pharmacyError(409, PharmacyErrorCode.CONFLICT, {
        reason: 'PAYMENT_EXCEEDS_DUE',
        duePaise: totalDue,
      });
    }
    const modes = await tx.paymentMode.findMany({
      where: { tenantId: actor.tenantId, id: { in: input.payments.map((p) => p.paymentModeId) } },
    });
    for (const [i, p] of input.payments.entries()) {
      const mode = modes.find((m) => m.id === p.paymentModeId);
      if (!mode || !mode.active)
        return invalid(`payments.${i}.paymentModeId`, 'PAYMENT_MODE_INVALID');
      if (mode.requiresReference && !p.referenceNo)
        return invalid(`payments.${i}.referenceNo`, 'REFERENCE_REQUIRED');
    }
    const today = hospitalToday(this.clock.now(), await hospitalZone(tx, actor.tenantId));
    const fy = financialYearOf(today);
    const receipt = await tx.pharmacyDueReceipt.create({
      data: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        profileId: profile.id,
        receiptNumber: await this.numbering.next(tx, profile, 'RECEIPT', fy),
        financialYear: fy,
        customerId: input.customerId,
        totalPaise: total,
        receivedBy: actor.userId,
        idempotencyKey: key,
        requestHash: hash,
      },
    });
    // the money goes to the oldest bill first, mode by mode
    const queue = input.payments.map((p) => ({ ...p, left: p.amountPaise }));
    let at = 0;
    for (const bill of bills) {
      let need = bill.due;
      while (need > 0 && at < queue.length) {
        const front = queue[at]!;
        const take = Math.min(need, front.left);
        await tx.pharmacySalePayment.create({
          data: {
            tenantId: actor.tenantId,
            saleId: bill.id,
            branchId: actor.branchId,
            paymentModeId: front.paymentModeId,
            amountPaise: take,
            referenceNo: front.referenceNo,
            receivedBy: actor.userId,
            shiftId,
            dueReceiptId: receipt.id,
          },
        });
        need -= take;
        front.left -= take;
        if (front.left === 0) at += 1;
      }
      if (at >= queue.length) break;
    }
    await this.audit(tx, actor, CREDIT_AUDIT.settle, receipt.id, 'Pharmacy dues settled', {
      totalPaise: total,
      payments: input.payments.length,
    });
    return { ...(await this.receiptView(tx, actor.tenantId, receipt.id)), replay: false };
  }

  async receiptView(tx: TenantTx, tenantId: string, id: string) {
    const r = await tx.pharmacyDueReceipt.findFirstOrThrow({ where: { tenantId, id } });
    const payments = await tx.pharmacySalePayment.findMany({
      where: { tenantId, dueReceiptId: id },
      orderBy: { paidAt: 'asc' },
    });
    const sales = await tx.pharmacySale.findMany({
      where: { tenantId, id: { in: payments.map((p) => p.saleId) } },
      select: { id: true, saleNumber: true },
    });
    const modes = await tx.paymentMode.findMany({
      where: { tenantId, id: { in: payments.map((p) => p.paymentModeId) } },
      select: { id: true, name: true },
    });
    const customer = await tx.pharmacyCustomer.findFirstOrThrow({
      where: { tenantId, id: r.customerId },
      select: { id: true, name: true, phone: true },
    });
    const profile = await tx.pharmacyBusinessProfile.findFirstOrThrow({
      where: { tenantId, id: r.profileId },
      select: {
        legalName: true,
        addressLine1: true,
        addressLine2: true,
        city: true,
        state: true,
        pincode: true,
        phone: true,
        gstin: true,
      },
    });
    const user = await tx.user.findFirst({
      where: { tenantId, id: r.receivedBy },
      select: { displayName: true },
    });
    return {
      id: r.id,
      receiptNumber: r.receiptNumber,
      createdAt: r.createdAt.toISOString(),
      totalPaise: r.totalPaise,
      customer,
      header: {
        legalName: profile.legalName,
        addressLine1: profile.addressLine1,
        addressLines: [
          profile.addressLine1,
          profile.addressLine2,
          [profile.city, profile.state, profile.pincode].filter(Boolean).join(', ') || null,
        ].filter((x, i, all): x is string => !!x && all.indexOf(x) === i),
        phone: profile.phone,
        gstin: profile.gstin,
      },
      receivedByName: user?.displayName ?? null,
      payments: payments.map((p) => ({
        saleId: p.saleId,
        saleNumber: sales.find((s) => s.id === p.saleId)?.saleNumber ?? null,
        modeName: modes.find((m) => m.id === p.paymentModeId)?.name ?? null,
        amountPaise: p.amountPaise,
        referenceNo: p.referenceNo,
      })),
    };
  }

  async receipt(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const r = await tx.pharmacyDueReceipt.findFirst({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, id },
        select: { id: true },
      });
      if (!r) return notFound();
      return this.receiptView(tx, actor.tenantId, id);
    });
  }

  /** Every customer who owes this branch money, as an Excel file (for example staff dues for payroll). */
  async exportDues(actor: PharmacyActor): Promise<Buffer> {
    const rows = await this.tenantDb.withTenant(
      (tx) =>
        tx.$queryRaw<
          Array<{
            name: string;
            customerType: string;
            phone: string | null;
            staffCode: string | null;
            bills: number;
            oldest: Date;
            due: bigint;
          }>
        >`
        SELECT c.name, c.customer_type AS "customerType", c.phone, u.code AS "staffCode",
               count(*)::int AS bills, min(s.created_at) AS oldest, sum(${DUE}) AS due
          FROM pharmacy_sales s
          JOIN pharmacy_customers c ON c.tenant_id = s.tenant_id AND c.id = s.customer_id
          LEFT JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.staff_user_id
         WHERE s.tenant_id = ${actor.tenantId} AND s.branch_id = ${actor.branchId} AND ${DUE} > 0
         GROUP BY c.id, u.code
         ORDER BY c.customer_type, c.name, c.id
         LIMIT 5000`,
    );
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Dues');
    sheet.columns = [
      { header: 'Customer', key: 'name', width: 28 },
      { header: 'Type', key: 'type', width: 14 },
      { header: 'Staff code', key: 'staffCode', width: 14 },
      { header: 'Phone', key: 'phone', width: 16 },
      { header: 'Open bills', key: 'bills', width: 10 },
      { header: 'Oldest bill', key: 'oldest', width: 14 },
      { header: 'Due (rupees)', key: 'due', width: 14 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const r of rows) {
      const text = (v: string | null) => (v === null ? null : { richText: [{ text: v }] });
      sheet.addRow({
        name: text(r.name),
        type: r.customerType,
        staffCode: text(r.staffCode),
        phone: text(r.phone),
        bills: r.bills,
        oldest: r.oldest.toISOString().slice(0, 10),
        due: Number(r.due) / 100,
      });
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}
