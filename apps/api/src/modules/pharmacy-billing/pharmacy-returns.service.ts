import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { StockEngine, type StockCtx } from '../pharmacy-stock/engine/stock-engine.service';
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
import { asHttp } from '../pharmacy-stock/pharmacy-stock-api.errors';
import {
  PHARMACY_MODULE_CODE,
  PHARMACY_PERMISSION as P,
} from '../pharmacy-stock/pharmacy-stock.config';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';
import { PharmacyNumbering } from './pharmacy-numbering';
import { shiftForMoney } from './pharmacy-shift-scope';
import { divRound, unitsOfLevel } from './pharmacy-sale-pricing';
import { parseReturn, type ReturnInput } from './pharmacy-returns.rules';

const PAGE = 25;
const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export const RETURN_AUDIT = {
  create: { action: 'PHARMACY_RETURN_CREATE', entityType: 'pharmacy_returns' },
} as const;

/**
 * Pharmacy Part 14: a return against the original bill. The credit note is worth what the returned units cost on that
 * bill (GST and discount included, in proportion; the last unit takes the remaining paise). Stock goes back to the same
 * batch; damaged or expired stock goes straight on to write-off. What the customer already paid comes back by mode;
 * what a credit customer still owed is lowered instead.
 */
@Injectable()
export class PharmacyReturnsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly engine: StockEngine,
    private readonly numbering: PharmacyNumbering,
    private readonly access: AccessService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(actor: PharmacyActor, saleId: string, body: unknown, headerKey: string | null) {
    const input = parsed(() => parseReturn(body));
    const key = headerKey ?? input.idempotencyKey;
    if (!key) return invalid('idempotencyKey', 'KEY_REQUIRED');
    if (key.length < C.keyMin || key.length > C.keyMax || /\s/.test(key))
      return invalid('idempotencyKey', 'KEY_INVALID');
    const { idempotencyKey: _k, ...rest } = input;
    const hash = createHash('sha256')
      .update(JSON.stringify({ branch: actor.branchId, saleId, ...rest }))
      .digest('hex');
    const needsApproval = await this.tenantDb.withTenant(async (tx) => {
      const s = await tx.pharmacySettings.findUnique({
        where: { tenantId: actor.tenantId },
        select: { returnNeedsApproval: true },
      });
      return s?.returnNeedsApproval ?? false;
    });
    const approver = await this.access.can(P.returnsApprove, actor.branchId, PHARMACY_MODULE_CODE);
    if (needsApproval && !approver) {
      throw pharmacyError(403, PharmacyErrorCode.FORBIDDEN, { reason: 'RETURN_NEEDS_APPROVAL' });
    }
    const run = () =>
      this.tenantDb.withTenant(
        (tx) => this.createIn(tx, actor, saleId, input, key, hash, needsApproval),
        { timeoutMs: 60_000 },
      );
    try {
      return await asHttp(run);
    } catch (error) {
      if ((error as { code?: string } | null)?.code === 'P2002') {
        return this.tenantDb.withTenant(async (tx) => {
          const row = await tx.pharmacyReturn.findUnique({
            where: { tenantId_idempotencyKey: { tenantId: actor.tenantId, idempotencyKey: key } },
          });
          if (!row || row.requestHash !== hash || row.createdBy !== actor.userId)
            return conflict('IDEMPOTENCY_KEY_REUSED');
          return { ...(await this.viewOf(tx, actor.tenantId, row.id)), replay: true };
        });
      }
      throw error;
    }
  }

  private async createIn(
    tx: TenantTx,
    actor: PharmacyActor,
    saleId: string,
    input: ReturnInput,
    key: string,
    hash: string,
    needsApproval: boolean,
  ) {
    const existing = await tx.pharmacyReturn.findUnique({
      where: { tenantId_idempotencyKey: { tenantId: actor.tenantId, idempotencyKey: key } },
    });
    if (existing) {
      if (existing.requestHash !== hash || existing.createdBy !== actor.userId)
        return conflict('IDEMPOTENCY_KEY_REUSED');
      return { ...(await this.viewOf(tx, actor.tenantId, existing.id)), replay: true };
    }
    // lock the bill: two returns of the same bill queue up
    const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM pharmacy_sales
      WHERE tenant_id = ${actor.tenantId} AND branch_id = ${actor.branchId} AND id = ${saleId} FOR UPDATE`;
    if (locked.length === 0) return notFound();
    const sale = await tx.pharmacySale.findFirstOrThrow({
      where: { tenantId: actor.tenantId, id: saleId },
    });
    const settings = await tx.pharmacySettings.findUnique({
      where: { tenantId: actor.tenantId },
      select: { returnMaxDays: true },
    });
    const now = this.clock.now();
    if (
      settings?.returnMaxDays != null &&
      now.getTime() - sale.createdAt.getTime() > settings.returnMaxDays * 86_400_000
    ) {
      throw pharmacyError(409, PharmacyErrorCode.CONFLICT, {
        reason: 'RETURN_WINDOW_PASSED',
        maxDays: settings.returnMaxDays,
      });
    }
    const today = hospitalToday(now, await hospitalZone(tx, actor.tenantId));
    const saleLines = await tx.pharmacySaleLine.findMany({
      where: { tenantId: actor.tenantId, saleId },
      orderBy: { lineNo: 'asc' },
    });
    const priorRows = await tx.pharmacyReturnLine.groupBy({
      by: ['saleLineId'],
      where: { tenantId: actor.tenantId, saleLineId: { in: saleLines.map((l) => l.id) } },
      _sum: { quantityUnits: true },
    });
    const prior = new Map(priorRows.map((r) => [r.saleLineId, r._sum.quantityUnits ?? 0]));
    const medicines = await tx.medicine.findMany({
      where: { tenantId: actor.tenantId, id: { in: saleLines.map((l) => l.medicineId) } },
      select: { id: true, canBeSoldLoose: true },
    });

    const parts = input.lines.map((l, i) => {
      const f = `lines.${i}`;
      const sl = saleLines.find((x) => x.lineNo === l.lineNo);
      if (!sl) return invalid(`${f}.lineNo`, 'LINE_NOT_FOUND');
      const levelUnits = unitsOfLevel(l.unit, sl.unitsPerPack, sl.packsPerBox);
      if (levelUnits === null) return invalid(`${f}.unit`, 'UNIT_NOT_AVAILABLE');
      if (l.unit === 'LOOSE' && !medicines.find((m) => m.id === sl.medicineId)?.canBeSoldLoose)
        return invalid(`${f}.unit`, 'LOOSE_NOT_ALLOWED');
      const units = l.quantity * levelUnits;
      const already = prior.get(sl.id) ?? 0;
      if (already + units > sl.quantityUnits) {
        throw pharmacyError(409, PharmacyErrorCode.CONFLICT, {
          reason: 'RETURN_EXCEEDS_SOLD',
          field: `${f}.quantity`,
          remainingUnits: sl.quantityUnits - already,
        });
      }
      // proportional to the original line; the last unit takes what is left, so nothing is ever over-returned
      const cum = (total: number, k: number) => divRound(total * k, sl.quantityUnits);
      const amount = cum(sl.lineTotalPaise, already + units) - cum(sl.lineTotalPaise, already);
      const taxable = Math.min(
        amount,
        cum(sl.taxablePaise, already + units) - cum(sl.taxablePaise, already),
      );
      const expired = isoDate(sl.expiryDate) < today;
      const disposition: 'RESTOCK' | 'DAMAGED' | 'EXPIRED' = expired ? 'EXPIRED' : l.disposition;
      return {
        sl,
        level: l.unit,
        quantity: l.quantity,
        units,
        amount,
        taxable,
        gst: amount - taxable,
        disposition,
      };
    });
    const total = parts.reduce((n, p) => n + p.amount, 0);
    if (total <= 0) return invalid('lines', 'NOTHING_TO_REFUND');
    const taxable = parts.reduce((n, p) => n + p.taxable, 0);

    // what is owed now decides how much goes back to the customer and how much only lowers the due
    const owed = sale.totalPaise - sale.reversedPaise - (sale.paidPaise - sale.refundedPaise);
    const refundNeeded = Math.max(0, total - owed);
    const refundGiven = input.refunds.reduce((n, p) => n + p.amountPaise, 0);
    if (refundGiven !== refundNeeded) {
      throw pharmacyError(400, PharmacyErrorCode.INVALID, {
        field: 'refunds',
        reason: 'REFUND_MISMATCH',
        refundPaise: refundNeeded,
      });
    }
    const modes = await tx.paymentMode.findMany({
      where: { tenantId: actor.tenantId, id: { in: input.refunds.map((p) => p.paymentModeId) } },
    });
    for (const [i, p] of input.refunds.entries()) {
      const mode = modes.find((m) => m.id === p.paymentModeId);
      if (!mode || !mode.active)
        return invalid(`refunds.${i}.paymentModeId`, 'PAYMENT_MODE_INVALID');
      if (mode.requiresReference && !p.referenceNo)
        return invalid(`refunds.${i}.referenceNo`, 'REFERENCE_REQUIRED');
    }

    const profile = await tx.pharmacyBusinessProfile.findFirstOrThrow({
      where: { tenantId: actor.tenantId, id: sale.profileId },
    });
    const shiftId = await shiftForMoney(tx, actor);
    const fy = financialYearOf(today);
    const ret = await tx.pharmacyReturn.create({
      data: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        saleId,
        profileId: profile.id,
        creditNoteNumber: await this.numbering.next(tx, profile, 'CREDIT_NOTE', fy),
        financialYear: fy,
        reason: input.reason,
        totalPaise: total,
        taxablePaise: taxable,
        gstPaise: total - taxable,
        refundPaise: refundGiven,
        dueReductionPaise: total - refundGiven,
        createdBy: actor.userId,
        approvedBy: needsApproval ? actor.userId : null,
        idempotencyKey: key,
        requestHash: hash,
      },
    });
    for (const [n, p] of parts.entries()) {
      await tx.pharmacyReturnLine.create({
        data: {
          tenantId: actor.tenantId,
          returnId: ret.id,
          lineNo: n + 1,
          saleLineId: p.sl.id,
          batchId: p.sl.batchId,
          unitLevel: p.level,
          quantityEntered: p.quantity,
          quantityUnits: p.units,
          amountPaise: p.amount,
          taxablePaise: p.taxable,
          gstPaise: p.gst,
          disposition: p.disposition,
        },
      });
    }
    for (const r of input.refunds) {
      await tx.pharmacyReturnRefund.create({
        data: {
          tenantId: actor.tenantId,
          returnId: ret.id,
          saleId,
          branchId: actor.branchId,
          paymentModeId: r.paymentModeId,
          amountPaise: r.amountPaise,
          referenceNo: r.referenceNo,
          paidBy: actor.userId,
          shiftId,
        },
      });
    }

    // stock: every returned unit goes back into its own batch; damaged and expired units are then written off
    const ctx: StockCtx = {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      userId: actor.userId,
      today,
    };
    const perBatch = new Map<string, number>();
    for (const p of parts) perBatch.set(p.sl.batchId, (perBatch.get(p.sl.batchId) ?? 0) + p.units);
    await this.engine.restore(tx, ctx, {
      allocations: [...perBatch].map(([batchId, quantityUnits]) => ({ batchId, quantityUnits })),
      reference: { type: 'PHARMACY_RETURN', id: ret.id },
      reason: 'Customer return',
      idempotencyKey: `ret-${ret.id}`,
    });
    const off = new Map<string, { units: number; kind: 'WRITE_OFF' | 'EXPIRED' }>();
    for (const p of parts) {
      if (p.disposition === 'RESTOCK') continue;
      const kind = p.disposition === 'EXPIRED' ? 'EXPIRED' : 'WRITE_OFF';
      const mapKey = `${p.sl.batchId}|${kind}`;
      off.set(mapKey, { units: (off.get(mapKey)?.units ?? 0) + p.units, kind });
    }
    let n = 0;
    for (const [mapKey, o] of off) {
      n += 1;
      await this.engine.issueFromBatch(tx, ctx, {
        batchId: mapKey.split('|')[0]!,
        quantityUnits: o.units,
        movementType: o.kind,
        reason: o.kind === 'EXPIRED' ? 'Returned after expiry' : 'Returned damaged',
        reference: { type: 'PHARMACY_RETURN', id: ret.id },
        idempotencyKey: `ret-${ret.id}-wo-${n}`,
      });
    }
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        branchId: actor.branchId,
        action: RETURN_AUDIT.create.action,
        entityType: RETURN_AUDIT.create.entityType,
        entityId: ret.id,
        reason: 'Pharmacy return made',
        metadata: {
          lines: parts.length,
          refunded: refundGiven > 0,
          writtenOff: [...off.values()].reduce((x, y) => x + y.units, 0),
          approved: needsApproval,
        },
      },
    });
    return { ...(await this.viewOf(tx, actor.tenantId, ret.id)), replay: false };
  }

  private async viewOf(tx: TenantTx, tenantId: string, id: string) {
    const r = await tx.pharmacyReturn.findFirstOrThrow({ where: { tenantId, id } });
    const [lines, refunds, sale, user] = await Promise.all([
      tx.pharmacyReturnLine.findMany({
        where: { tenantId, returnId: id },
        orderBy: { lineNo: 'asc' },
      }),
      tx.pharmacyReturnRefund.findMany({
        where: { tenantId, returnId: id },
        orderBy: { createdAt: 'asc' },
      }),
      tx.pharmacySale.findFirstOrThrow({
        where: { tenantId, id: r.saleId },
        select: { saleNumber: true, customerName: true },
      }),
      tx.user.findFirst({ where: { tenantId, id: r.createdBy }, select: { displayName: true } }),
    ]);
    const saleLines = await tx.pharmacySaleLine.findMany({
      where: { tenantId, id: { in: lines.map((l) => l.saleLineId) } },
      select: { id: true, lineNo: true, medicineName: true, batchNumber: true, gstRateBp: true },
    });
    const modes = await tx.paymentMode.findMany({
      where: { tenantId, id: { in: refunds.map((x) => x.paymentModeId) } },
      select: { id: true, name: true },
    });
    return {
      id: r.id,
      creditNoteNumber: r.creditNoteNumber,
      saleId: r.saleId,
      saleNumber: sale.saleNumber,
      customerName: sale.customerName,
      reason: r.reason,
      createdAt: r.createdAt.toISOString(),
      createdByName: user?.displayName ?? null,
      totalPaise: r.totalPaise,
      taxablePaise: r.taxablePaise,
      gstPaise: r.gstPaise,
      refundPaise: r.refundPaise,
      dueReductionPaise: r.dueReductionPaise,
      lines: lines.map((l) => {
        const sl = saleLines.find((x) => x.id === l.saleLineId);
        return {
          lineNo: l.lineNo,
          saleLineNo: sl?.lineNo ?? null,
          medicineName: sl?.medicineName ?? null,
          batchNumber: sl?.batchNumber ?? null,
          gstRateBp: sl?.gstRateBp ?? null,
          unit: l.unitLevel,
          quantity: l.quantityEntered,
          quantityUnits: l.quantityUnits,
          amountPaise: l.amountPaise,
          taxablePaise: l.taxablePaise,
          gstPaise: l.gstPaise,
          disposition: l.disposition,
        };
      }),
      refunds: refunds.map((x) => ({
        modeName: modes.find((m) => m.id === x.paymentModeId)?.name ?? null,
        amountPaise: x.amountPaise,
        referenceNo: x.referenceNo,
      })),
    };
  }

  private async mayOpen(tx: TenantTx, actor: PharmacyActor, id: string) {
    const canRead = await this.access.can(P.salesRead, actor.branchId, PHARMACY_MODULE_CODE);
    const r = await tx.pharmacyReturn.findFirst({
      where: { tenantId: actor.tenantId, branchId: actor.branchId, id },
      select: { createdBy: true },
    });
    if (!r || (!canRead && r.createdBy !== actor.userId)) return notFound();
  }

  async get(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      await this.mayOpen(tx, actor, id);
      return this.viewOf(tx, actor.tenantId, id);
    });
  }

  /** The credit note as a printable document: the pharmacy header, the bill it belongs to, the lines and the refund. */
  async printData(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      await this.mayOpen(tx, actor, id);
      const view = await this.viewOf(tx, actor.tenantId, id);
      const r = await tx.pharmacyReturn.findFirstOrThrow({
        where: { tenantId: actor.tenantId, id },
        select: { profileId: true },
      });
      const profile = await tx.pharmacyBusinessProfile.findFirstOrThrow({
        where: { tenantId: actor.tenantId, id: r.profileId },
      });
      const licences = await tx.pharmacyDrugLicence.findMany({
        where: { tenantId: actor.tenantId, profileId: profile.id, active: true },
        orderBy: { createdAt: 'asc' },
      });
      return {
        ...view,
        header: {
          legalName: profile.legalName,
          addressLines: [
            profile.addressLine1,
            profile.addressLine2,
            [profile.city, profile.state, profile.pincode].filter(Boolean).join(', ') || null,
          ].filter((x, i, all): x is string => !!x && all.indexOf(x) === i),
          phone: profile.phone,
          gstin: profile.gstin,
          licences: licences.map((l) => `${l.label} ${l.number}`),
        },
        footerText: profile.footerText,
      };
    });
  }

  async ofSale(actor: PharmacyActor, saleId: string) {
    const canRead = await this.access.can(P.salesRead, actor.branchId, PHARMACY_MODULE_CODE);
    return this.tenantDb.withTenant(async (tx) => {
      const sale = await tx.pharmacySale.findFirst({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, id: saleId },
        select: { billedBy: true },
      });
      if (!sale) return notFound();
      const rows = await tx.pharmacyReturn.findMany({
        where: {
          tenantId: actor.tenantId,
          saleId,
          ...(canRead ? {} : { createdBy: actor.userId }),
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          creditNoteNumber: true,
          totalPaise: true,
          refundPaise: true,
          createdAt: true,
        },
      });
      return { items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) };
    });
  }

  async list(actor: PharmacyActor, q: { q?: string; page: number }) {
    return this.tenantDb.withTenant(async (tx) => {
      const where = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        ...(q.q
          ? { creditNoteNumber: { contains: q.q.slice(0, 60), mode: 'insensitive' as const } }
          : {}),
      };
      const [total, rows] = await Promise.all([
        tx.pharmacyReturn.count({ where }),
        tx.pharmacyReturn.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (q.page - 1) * PAGE,
          take: PAGE,
        }),
      ]);
      const sales = await tx.pharmacySale.findMany({
        where: { tenantId: actor.tenantId, id: { in: rows.map((r) => r.saleId) } },
        select: { id: true, saleNumber: true },
      });
      return {
        page: q.page,
        pageSize: PAGE,
        total,
        items: rows.map((r) => ({
          id: r.id,
          creditNoteNumber: r.creditNoteNumber,
          saleNumber: sales.find((s) => s.id === r.saleId)?.saleNumber ?? null,
          reason: r.reason,
          totalPaise: r.totalPaise,
          refundPaise: r.refundPaise,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    });
  }
}
