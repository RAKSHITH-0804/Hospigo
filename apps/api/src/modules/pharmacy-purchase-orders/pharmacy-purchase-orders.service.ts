import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { breakdownUnits } from '../pharmacy-stock/engine/stock-display';
import { StockEngine, type StockCtx } from '../pharmacy-stock/engine/stock-engine.service';
import { StockEngineError } from '../pharmacy-stock/engine/stock-errors';
import { entryFactor } from '../pharmacy-stock/engine/stock-money';
import {
  financialYearOf,
  hospitalToday,
  hospitalZone,
  isoDate as iso,
} from '../pharmacy-stock/engine/stock-time';
import {
  PharmacyErrorCode,
  invalid,
  notFound,
  parsed,
  pharmacyError,
} from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { PO_NUMBER_FORMAT_DEFAULT, formatPoNumber } from '../pharmacy-stock/pharmacy-po-number';
import { asHttp } from '../pharmacy-stock/pharmacy-stock-api.errors';
import { parseReceipt } from '../pharmacy-stock/pharmacy-stock-api.rules';
import {
  PHARMACY_PO_AUDIT as AUDIT,
  PHARMACY_PO_CONFIG as C,
  type PoStatus,
} from './pharmacy-purchase-orders.config';
import {
  parseCreate,
  parsePoReceive,
  parseUpdate,
  type PoBody,
} from './pharmacy-purchase-orders.rules';
import { PHARMACY_JOB_TIMEOUT_MS } from '../pharmacy-stock/pharmacy-stock.config';

const LONG_JOB = { timeoutMs: PHARMACY_JOB_TIMEOUT_MS.standard } as const;
const conflictAt = (reason: string, field?: string, extra?: Record<string, unknown>): never => {
  throw pharmacyError(409, PharmacyErrorCode.CONFLICT, {
    reason,
    ...(field ? { field } : {}),
    ...(extra ?? {}),
  });
};

type Structure = { unitsPerPack: number; packsPerBox: number | null };

/**
 * Purchase orders (P1b): create, change while a draft, send (after approval when the hospital setting asks for it),
 * receive against the order with partial deliveries (through the stock engine's goods receipt), cancel, close short.
 * An order belongs to one branch; only that branch sees and receives it. Hospital, branch and user come from the
 * token only. The order number comes from a per-year counter and the hospital's number format.
 */
@Injectable()
export class PharmacyPurchaseOrdersService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly engine: StockEngine,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async ctxOf(tx: TenantTx, actor: PharmacyActor): Promise<StockCtx> {
    const zone = await hospitalZone(tx, actor.tenantId);
    return {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      userId: actor.userId,
      today: hospitalToday(this.clock.now(), zone),
    };
  }

  // ------------------------------------------------------------------------------------------ views

  private async viewOf(tx: TenantTx, tenantId: string, id: string) {
    const po = await tx.pharmacyPurchaseOrder.findFirstOrThrow({
      where: { id, tenantId },
      include: { lines: { where: { removed: false }, orderBy: { lineNo: 'asc' } } },
    });
    const supplier = await tx.pharmacySupplier.findFirst({
      where: { tenantId, id: po.supplierId },
      select: { id: true, code: true, name: true, active: true },
    });
    const medicines = await tx.medicine.findMany({
      where: { tenantId, id: { in: po.lines.map((l) => l.medicineId) } },
      select: {
        id: true,
        code: true,
        name: true,
        unit: true,
        packUnit: true,
        unitsPerPack: true,
        packsPerBox: true,
      },
    });
    const byId = new Map(medicines.map((m) => [m.id, m]));
    const links = await tx.pharmacyPoReceiptLine.findMany({
      where: { tenantId, poLineId: { in: po.lines.map((l) => l.id) } },
      select: { poLineId: true, receiptLineId: true, quantityUnits: true },
    });
    const receivedOf = new Map<string, number>();
    for (const l of links)
      receivedOf.set(l.poLineId, (receivedOf.get(l.poLineId) ?? 0) + l.quantityUnits);
    const receiptLines = await tx.pharmacyGoodsReceiptLine.findMany({
      where: { tenantId, id: { in: links.map((l) => l.receiptLineId) } },
      select: { receiptId: true },
    });
    const receipts = await tx.pharmacyGoodsReceipt.findMany({
      where: { tenantId, id: { in: [...new Set(receiptLines.map((l) => l.receiptId))] } },
      select: { id: true, supplierInvoiceNo: true, receivedDate: true },
      orderBy: { receivedDate: 'asc' },
    });
    const lines = po.lines.map((l) => {
      const m = byId.get(l.medicineId);
      const received = receivedOf.get(l.id) ?? 0;
      const s: Structure = {
        unitsPerPack: m?.unitsPerPack ?? 1,
        packsPerBox: m?.packsPerBox ?? null,
      };
      return {
        id: l.id,
        lineNo: l.lineNo,
        medicineId: l.medicineId,
        medicineCode: m?.code ?? null,
        medicineName: m?.name ?? null,
        unit: m?.unit ?? null,
        packUnit: m?.packUnit ?? null,
        packsPerBox: s.packsPerBox,
        unitsPerPack: s.unitsPerPack,
        enteredUnit: l.enteredUnit,
        enteredQuantity: l.enteredQuantity,
        expectedPricePaise: l.expectedPricePaise,
        orderedUnits: l.orderedUnits,
        receivedUnits: received,
        remainingUnits: l.orderedUnits - received,
        ordered: breakdownUnits(l.orderedUnits, s.unitsPerPack, s.packsPerBox),
        received: breakdownUnits(received, s.unitsPerPack, s.packsPerBox),
        remaining: breakdownUnits(l.orderedUnits - received, s.unitsPerPack, s.packsPerBox),
      };
    });
    return {
      id: po.id,
      number: po.number,
      status: po.status as PoStatus,
      branchId: po.branchId,
      supplier: supplier ?? { id: po.supplierId, code: null, name: null, active: false },
      note: po.note,
      expectedDate: po.expectedDate ? iso(po.expectedDate) : null,
      createdAt: po.createdAt,
      approvedAt: po.approvedAt,
      sentAt: po.sentAt,
      cancelledAt: po.cancelledAt,
      orderedUnits: lines.reduce((n, l) => n + l.orderedUnits, 0),
      receivedUnits: lines.reduce((n, l) => n + l.receivedUnits, 0),
      lines,
      receipts: receipts.map((r) => ({
        id: r.id,
        supplierInvoiceNo: r.supplierInvoiceNo,
        receivedDate: iso(r.receivedDate),
      })),
    };
  }

  private async ownOrder(tx: TenantTx, actor: PharmacyActor, id: string) {
    const po = await tx.pharmacyPurchaseOrder.findFirst({
      where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
    });
    return po ?? notFound();
  }

  // ------------------------------------------------------------------------------------------ read

  async list(
    actor: PharmacyActor,
    query: { status?: string; supplierId?: string; q?: string; page?: number },
  ) {
    if (query.status !== undefined && !(C.statuses as readonly string[]).includes(query.status)) {
      return invalid('status', 'STATUS_INVALID');
    }
    if (query.supplierId !== undefined && !C.idPattern.test(query.supplierId)) {
      return invalid('supplierId', 'ID_INVALID');
    }
    const typed = (query.q ?? '').trim().slice(0, C.searchMaxLength);
    // the database would read these as wildcards; a number never holds them, so a text of only those matches nothing
    const q = typed.replace(/[%_\\]/g, '');
    const page = Math.max(query.page ?? 1, 1);
    if (typed !== '' && q === '') return { page, pageSize: C.listPageSize, total: 0, items: [] };
    return this.tenantDb.withTenant(async (tx) => {
      const where = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.supplierId ? { supplierId: query.supplierId } : {}),
        ...(q ? { number: { contains: q, mode: 'insensitive' as const } } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.pharmacyPurchaseOrder.count({ where }),
        tx.pharmacyPurchaseOrder.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * C.listPageSize,
          take: C.listPageSize,
          select: { id: true },
        }),
      ]);
      const items = [];
      for (const r of rows) {
        const v = await this.viewOf(tx, actor.tenantId, r.id);
        items.push({
          id: v.id,
          number: v.number,
          status: v.status,
          supplier: v.supplier,
          createdAt: v.createdAt,
          sentAt: v.sentAt,
          lineCount: v.lines.length,
          orderedUnits: v.orderedUnits,
          receivedUnits: v.receivedUnits,
        });
      }
      return { page, pageSize: C.listPageSize, total, items };
    });
  }

  async get(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      await this.ownOrder(tx, actor, id);
      return this.viewOf(tx, actor.tenantId, id);
    });
  }

  // ------------------------------------------------------------------------------------------ create and change

  /** Checks the supplier and the medicines of a body and works out the units of every line. */
  private async plan(tx: TenantTx, actor: PharmacyActor, input: PoBody) {
    const supplier = await tx.pharmacySupplier.findFirst({
      where: { id: input.supplierId, tenantId: actor.tenantId },
      select: { id: true, active: true },
    });
    if (!supplier) return invalid('supplierId', 'SUPPLIER_NOT_FOUND');
    if (!supplier.active) return conflictAt('SUPPLIER_INACTIVE', 'supplierId');
    const ids = input.lines.map((l) => l.medicineId);
    const dupe = ids.findIndex((id, i) => ids.indexOf(id) !== i);
    if (dupe >= 0) return invalid(`lines.${dupe}.medicineId`, 'DUPLICATE_MEDICINE');
    const medicines = await tx.medicine.findMany({
      where: { tenantId: actor.tenantId, id: { in: ids } },
      select: { id: true, active: true, unitsPerPack: true, packsPerBox: true },
    });
    const byId = new Map(medicines.map((m) => [m.id, m]));
    return input.lines.map((line, i) => {
      const m = byId.get(line.medicineId);
      if (!m) return invalid(`lines.${i}.medicineId`, 'MEDICINE_NOT_FOUND');
      if (!m.active) return conflictAt('MEDICINE_INACTIVE', `lines.${i}.medicineId`);
      let factor: number;
      try {
        factor = entryFactor(line.enteredUnit, m);
      } catch (error) {
        if (error instanceof StockEngineError) return invalid(`lines.${i}.enteredUnit`, error.code);
        throw error;
      }
      const orderedUnits = line.enteredQuantity * factor;
      if (orderedUnits > 1_000_000) return invalid(`lines.${i}.enteredQuantity`, 'LINE_TOO_LARGE');
      return { line, orderedUnits };
    });
  }

  private async nextNumber(tx: TenantTx, actor: PharmacyActor, financialYear: number) {
    const settings = await tx.pharmacySettings.findUnique({
      where: { tenantId: actor.tenantId },
      select: { poNumberFormat: true },
    });
    const rows = await tx.$queryRaw<Array<{ last_number: number }>>`INSERT INTO pharmacy_po_counters
         (id, tenant_id, financial_year, last_number)
       VALUES (${randomUUID()}, ${actor.tenantId}, ${financialYear}, 1)
       ON CONFLICT (tenant_id, financial_year)
       DO UPDATE SET last_number = pharmacy_po_counters.last_number + 1
       RETURNING last_number`;
    return formatPoNumber(
      settings?.poNumberFormat ?? PO_NUMBER_FORMAT_DEFAULT,
      financialYear,
      rows[0]!.last_number,
    );
  }

  async create(actor: PharmacyActor, body: unknown, headerKey: string | null) {
    const input = parsed(() => parseCreate(body));
    const key = headerKey ?? input.idempotencyKey;
    if (!key) return invalid('idempotencyKey', 'KEY_REQUIRED');
    if (key.length < C.keyMin || key.length > C.keyMax || /\s/.test(key)) {
      return invalid('idempotencyKey', 'KEY_INVALID');
    }
    const hash = createHash('sha256')
      .update(
        JSON.stringify({
          branch: actor.branchId,
          supplierId: input.supplierId,
          note: input.note,
          expectedDate: input.expectedDate,
          lines: input.lines,
        }),
      )
      .digest('hex');
    try {
      return await this.createOnce(actor, input, key, hash);
    } catch (error) {
      // two identical requests at the same moment: the unique key lets one win, the other answers with that order
      if ((error as { code?: string } | null)?.code !== 'P2002') throw error;
      return this.createOnce(actor, input, key, hash);
    }
  }

  private async createOnce(
    actor: PharmacyActor,
    input: ReturnType<typeof parseCreate>,
    key: string,
    hash: string,
  ) {
    return this.tenantDb.withTenant(async (tx) => {
      const existing = await tx.pharmacyPurchaseOrder.findUnique({
        where: { tenantId_idempotencyKey: { tenantId: actor.tenantId, idempotencyKey: key } },
        select: { id: true, branchId: true, requestHash: true },
      });
      if (existing) {
        if (existing.branchId !== actor.branchId || existing.requestHash !== hash) {
          return conflictAt('IDEMPOTENCY_KEY_REUSED', 'idempotencyKey');
        }
        return { replay: true, ...(await this.viewOf(tx, actor.tenantId, existing.id)) };
      }
      const ctx = await this.ctxOf(tx, actor);
      const planned = await this.plan(tx, actor, input);
      const fy = financialYearOf(ctx.today);
      const number = await this.nextNumber(tx, actor, fy);
      const po = await tx.pharmacyPurchaseOrder.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          supplierId: input.supplierId,
          number,
          financialYear: fy,
          note: input.note,
          expectedDate: input.expectedDate ? new Date(`${input.expectedDate}T00:00:00.000Z`) : null,
          createdBy: actor.userId,
          idempotencyKey: key,
          requestHash: hash,
        },
        select: { id: true },
      });
      for (const [i, p] of planned.entries()) {
        await tx.pharmacyPurchaseOrderLine.create({
          data: {
            tenantId: actor.tenantId,
            poId: po.id,
            lineNo: i + 1,
            medicineId: p.line.medicineId,
            enteredUnit: p.line.enteredUnit,
            enteredQuantity: p.line.enteredQuantity,
            orderedUnits: p.orderedUnits,
            expectedPricePaise: p.line.expectedPricePaise,
          },
        });
      }
      await this.audit(tx, actor, AUDIT.create, po.id, 'Pharmacy purchase order created', {
        kind: 'CREATE',
        lines: planned.length,
      });
      return { replay: false, ...(await this.viewOf(tx, actor.tenantId, po.id)) };
    }, LONG_JOB);
  }

  /** Changes a DRAFT: the supplier, the note, the date and the lines (new, changed, and left out = removed). */
  async update(actor: PharmacyActor, id: string, body: unknown) {
    const input = parsed(() => parseUpdate(body));
    return this.tenantDb.withTenant(async (tx) => {
      const locked = await this.lock(tx, actor, id);
      if (locked !== 'DRAFT') return conflictAt('NOT_A_DRAFT');
      const planned = await this.plan(tx, actor, input);
      const existing = await tx.pharmacyPurchaseOrderLine.findMany({
        where: { tenantId: actor.tenantId, poId: id },
      });
      const byId = new Map(existing.map((l) => [l.id, l]));
      const kept = new Set<string>();
      for (const [i, p] of planned.entries()) {
        if (p.line.lineId && (!byId.has(p.line.lineId) || byId.get(p.line.lineId)!.removed)) {
          return invalid(`lines.${i}.lineId`, 'LINE_NOT_FOUND');
        }
        if (p.line.lineId) {
          if (kept.has(p.line.lineId)) return invalid(`lines.${i}.lineId`, 'DUPLICATE_LINE');
          kept.add(p.line.lineId);
        }
      }
      // a line that is left out is removed first, so the medicine can move to another line of the same order
      for (const l of existing) {
        if (!l.removed && !kept.has(l.id)) {
          await tx.pharmacyPurchaseOrderLine.update({
            where: { tenantId_id: { tenantId: actor.tenantId, id: l.id } },
            data: { removed: true },
          });
        }
      }
      let nextNo = existing.reduce((n, l) => Math.max(n, l.lineNo), 0);
      for (const p of planned) {
        const data = {
          medicineId: p.line.medicineId,
          enteredUnit: p.line.enteredUnit,
          enteredQuantity: p.line.enteredQuantity,
          orderedUnits: p.orderedUnits,
          expectedPricePaise: p.line.expectedPricePaise,
        };
        if (p.line.lineId) {
          await tx.pharmacyPurchaseOrderLine.update({
            where: { tenantId_id: { tenantId: actor.tenantId, id: p.line.lineId } },
            data,
          });
        } else {
          nextNo += 1;
          await tx.pharmacyPurchaseOrderLine.create({
            data: { tenantId: actor.tenantId, poId: id, lineNo: nextNo, ...data },
          });
        }
      }
      await tx.pharmacyPurchaseOrder.update({
        where: { tenantId_id: { tenantId: actor.tenantId, id } },
        data: {
          supplierId: input.supplierId,
          note: input.note,
          expectedDate: input.expectedDate ? new Date(`${input.expectedDate}T00:00:00.000Z`) : null,
        },
      });
      await this.audit(tx, actor, AUDIT.change, id, 'Pharmacy purchase order changed', {
        kind: 'CHANGE',
        lines: planned.length,
      });
      return this.viewOf(tx, actor.tenantId, id);
    }, LONG_JOB);
  }

  // ------------------------------------------------------------------------------------------ status moves

  /** Locks the order of this branch for the rest of the transaction and returns its status (404 if it is not here). */
  private async lock(tx: TenantTx, actor: PharmacyActor, id: string): Promise<PoStatus> {
    const rows = await tx.$queryRaw<
      Array<{ status: string }>
    >`SELECT status FROM pharmacy_purchase_orders
       WHERE tenant_id = ${actor.tenantId} AND branch_id = ${actor.branchId} AND id = ${id} FOR UPDATE`;
    if (rows.length === 0) return notFound();
    return rows[0]!.status as PoStatus;
  }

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

  /**
   * One status move. `from` lists where the move may start; an order already at the target answers with itself
   * (a double click does nothing more); anything else is a 409.
   */
  private async move(
    actor: PharmacyActor,
    id: string,
    move: {
      to: PoStatus | ((tx: TenantTx) => Promise<PoStatus>);
      from: PoStatus[];
      data: (now: Date, to: PoStatus) => Record<string, unknown>;
      kind: string;
      guard?: (tx: TenantTx) => Promise<void>;
      /** false: an order already at the target is refused instead of answered with itself */
      replay?: boolean;
    },
  ) {
    return this.tenantDb.withTenant(async (tx) => {
      const status = await this.lock(tx, actor, id);
      const to = typeof move.to === 'function' ? await move.to(tx) : move.to;
      if (status === to && !move.from.includes(status) && move.replay !== false) {
        return this.viewOf(tx, actor.tenantId, id);
      }
      if (!move.from.includes(status))
        return conflictAt('STATUS_NOT_ALLOWED', undefined, { status });
      if (move.guard) await move.guard(tx);
      await tx.pharmacyPurchaseOrder.update({
        where: { tenantId_id: { tenantId: actor.tenantId, id } },
        data: { status: to, ...move.data(this.clock.now(), to) },
      });
      await this.audit(tx, actor, AUDIT.status, id, 'Pharmacy purchase order status changed', {
        kind: move.kind,
        to,
      });
      return this.viewOf(tx, actor.tenantId, id);
    });
  }

  /** Sends the order to the supplier, or to approval first when the hospital setting asks for it. */
  async send(actor: PharmacyActor, id: string) {
    return this.move(actor, id, {
      from: ['DRAFT'],
      kind: 'SEND',
      to: async (tx) => {
        const s = await tx.pharmacySettings.findUnique({
          where: { tenantId: actor.tenantId },
          select: { poRequiresApproval: true },
        });
        return s?.poRequiresApproval ? 'PENDING_APPROVAL' : 'SENT';
      },
      guard: async (tx) => {
        const supplier = await tx.pharmacyPurchaseOrder.findFirstOrThrow({
          where: { id, tenantId: actor.tenantId },
          select: { lines: { where: { removed: false }, select: { id: true } } },
        });
        if (supplier.lines.length === 0) return invalid('lines', 'NO_LINES');
      },
      // the sender fields belong only to a SENT order (an order waiting for approval has not been sent yet)
      data: (now, to) => (to === 'SENT' ? { sentBy: actor.userId, sentAt: now } : {}),
    });
  }

  async approve(actor: PharmacyActor, id: string) {
    return this.move(actor, id, {
      from: ['PENDING_APPROVAL'],
      kind: 'APPROVE',
      to: 'SENT',
      data: (now) => ({
        approvedBy: actor.userId,
        approvedAt: now,
        sentBy: actor.userId,
        sentAt: now,
      }),
    });
  }

  async reject(actor: PharmacyActor, id: string) {
    return this.move(actor, id, {
      from: ['PENDING_APPROVAL'],
      kind: 'REJECT',
      replay: false,
      to: 'DRAFT',
      data: () => ({}),
    });
  }

  async cancel(actor: PharmacyActor, id: string) {
    return this.move(actor, id, {
      from: ['DRAFT', 'PENDING_APPROVAL', 'SENT'],
      kind: 'CANCEL',
      to: 'CANCELLED',
      guard: async (tx) => {
        const received = await tx.pharmacyPoReceiptLine.count({
          where: {
            tenantId: actor.tenantId,
            poLineId: {
              in: (
                await tx.pharmacyPurchaseOrderLine.findMany({
                  where: { tenantId: actor.tenantId, poId: id },
                  select: { id: true },
                })
              ).map((l) => l.id),
            },
          },
        });
        if (received > 0) return conflictAt('GOODS_RECEIVED');
      },
      data: (now) => ({ cancelledBy: actor.userId, cancelledAt: now }),
    });
  }

  /** Closes an order that was only partly delivered (nothing more is expected). */
  async close(actor: PharmacyActor, id: string) {
    return this.move(actor, id, {
      from: ['PART_RECEIVED'],
      kind: 'CLOSE',
      to: 'RECEIVED',
      data: () => ({}),
    });
  }

  // ------------------------------------------------------------------------------------------ receive

  async receive(actor: PharmacyActor, id: string, body: unknown, headerKey: string | null) {
    const input = parsed(() => parsePoReceive(body));
    const key = headerKey ?? input.idempotencyKey;
    if (!key) return invalid('idempotencyKey', 'KEY_REQUIRED');
    return this.tenantDb.withTenant(async (tx) => {
      // the order is locked: two deliveries at the same moment are taken one after the other
      const status = await this.lock(tx, actor, id);
      const po = await tx.pharmacyPurchaseOrder.findFirstOrThrow({
        where: { id, tenantId: actor.tenantId },
        select: { supplierId: true },
      });
      const lines = await tx.pharmacyPurchaseOrderLine.findMany({
        where: { tenantId: actor.tenantId, poId: id, removed: false },
      });
      const lineOf = new Map(lines.map((l) => [l.id, l]));
      const medicines = await tx.medicine.findMany({
        where: { tenantId: actor.tenantId, id: { in: lines.map((l) => l.medicineId) } },
        select: { id: true, unitsPerPack: true, packsPerBox: true },
      });
      const medicineOf = new Map(medicines.map((m) => [m.id, m]));

      // a repeat of a delivery that was already taken (same key) answers with the order as it is
      const already = await tx.pharmacyGoodsReceipt.findUnique({
        where: { tenantId_idempotencyKey: { tenantId: actor.tenantId, idempotencyKey: key } },
        select: { id: true },
      });
      if (!already && status !== 'SENT' && status !== 'PART_RECEIVED') {
        return conflictAt('NOT_OPEN_FOR_RECEIPT', undefined, { status });
      }

      const request = parsed(() =>
        parseReceipt({
          supplierId: po.supplierId,
          supplierInvoiceNo: input.supplierInvoiceNo,
          receivedDate: input.receivedDate,
          note: input.note ?? undefined,
          idempotencyKey: key,
          lines: input.lines.map((l, i) => {
            const orderLine = lineOf.get(l.poLineId);
            if (!orderLine) return invalid(`lines.${i}.poLineId`, 'ORDER_LINE_NOT_FOUND');
            return {
              medicineId: orderLine.medicineId,
              batchNumber: l.batchNumber,
              expiry: l.expiry,
              enteredUnit: l.enteredUnit,
              enteredQuantity: l.enteredQuantity,
              freeQuantity: l.freeQuantity,
              enteredPricePaise: l.enteredPricePaise,
              mrpPerPackPaise: l.mrpPerPackPaise,
            };
          }),
        }),
      );

      if (!already) {
        // never more than was ordered, per order line, free units included
        const asked = new Map<string, number>();
        const done = await tx.pharmacyPoReceiptLine.groupBy({
          by: ['poLineId'],
          where: { tenantId: actor.tenantId, poLineId: { in: lines.map((l) => l.id) } },
          _sum: { quantityUnits: true },
        });
        const doneOf = new Map(done.map((d) => [d.poLineId, d._sum.quantityUnits ?? 0]));
        for (const [i, l] of input.lines.entries()) {
          const orderLine = lineOf.get(l.poLineId)!;
          const m = medicineOf.get(orderLine.medicineId)!;
          let factor: number;
          try {
            factor = entryFactor(request.lines[i]!.enteredUnit, m);
          } catch (error) {
            if (error instanceof StockEngineError) {
              return invalid(`lines.${i}.enteredUnit`, error.code);
            }
            throw error;
          }
          const units = (l.enteredQuantity + l.freeQuantity) * factor;
          const total = (asked.get(l.poLineId) ?? 0) + units;
          asked.set(l.poLineId, total);
          const remaining = orderLine.orderedUnits - (doneOf.get(l.poLineId) ?? 0);
          if (total > remaining) {
            return conflictAt('OVER_RECEIPT', `lines.${i}.enteredQuantity`, {
              remainingUnits: remaining,
            });
          }
        }
      }

      const ctx = await this.ctxOf(tx, actor);
      const result = await asHttp(() =>
        this.engine.receiveGoods(tx, ctx, {
          supplierId: request.supplierId,
          supplierInvoiceNo: request.supplierInvoiceNo,
          receivedDate: request.receivedDate,
          note: request.note,
          idempotencyKey: key,
          lines: request.lines,
        }),
      );
      if (!result.replay) {
        const receiptLines = await tx.pharmacyGoodsReceiptLine.findMany({
          where: { tenantId: actor.tenantId, receiptId: result.receipt.id },
          orderBy: { lineNo: 'asc' },
          select: { id: true, quantityUnits: true },
        });
        // the receipt keeps the order of the request lines, so line n belongs to order line n
        for (const [i, rl] of receiptLines.entries()) {
          await tx.pharmacyPoReceiptLine.create({
            data: {
              tenantId: actor.tenantId,
              poLineId: input.lines[i]!.poLineId,
              receiptLineId: rl.id,
              quantityUnits: rl.quantityUnits,
            },
          });
        }
        const sums = await tx.pharmacyPoReceiptLine.groupBy({
          by: ['poLineId'],
          where: { tenantId: actor.tenantId, poLineId: { in: lines.map((l) => l.id) } },
          _sum: { quantityUnits: true },
        });
        const sumOf = new Map(sums.map((s) => [s.poLineId, s._sum.quantityUnits ?? 0]));
        const complete = lines.every((l) => (sumOf.get(l.id) ?? 0) >= l.orderedUnits);
        const next: PoStatus = complete ? 'RECEIVED' : 'PART_RECEIVED';
        if (next !== status) {
          await tx.pharmacyPurchaseOrder.update({
            where: { tenantId_id: { tenantId: actor.tenantId, id } },
            data: { status: next },
          });
        }
        await this.audit(tx, actor, AUDIT.receive, id, 'Pharmacy goods received against an order', {
          kind: 'RECEIVE',
          lines: receiptLines.length,
          complete,
        });
      }
      return {
        replay: result.replay,
        receiptId: result.receipt.id,
        order: await this.viewOf(tx, actor.tenantId, id),
      };
    }, LONG_JOB);
  }

  // ------------------------------------------------------------------------------------------ price history

  /** What each supplier charged for a medicine, from the goods receipts (never edited), newest first, hospital-wide. */
  async priceHistory(
    actor: PharmacyActor,
    medicineId: string,
    query: { supplierId?: string; page?: number },
  ) {
    if (query.supplierId !== undefined && !C.idPattern.test(query.supplierId)) {
      return invalid('supplierId', 'ID_INVALID');
    }
    const page = Math.max(query.page ?? 1, 1);
    return this.tenantDb.withTenant(async (tx) => {
      const medicine = await tx.medicine.findFirst({
        where: { id: medicineId, tenantId: actor.tenantId },
        select: { id: true, code: true, name: true, unit: true, packUnit: true },
      });
      if (!medicine) return notFound();
      const where = {
        tenantId: actor.tenantId,
        medicineId,
        ...(query.supplierId ? { receipt: { supplierId: query.supplierId } } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.pharmacyGoodsReceiptLine.count({ where }),
        tx.pharmacyGoodsReceiptLine.findMany({
          where,
          orderBy: [
            { receipt: { receivedDate: 'desc' } },
            { receipt: { createdAt: 'desc' } },
            { id: 'desc' },
          ],
          skip: (page - 1) * C.historyPageSize,
          take: C.historyPageSize,
          select: {
            id: true,
            batchNumber: true,
            costPerPackPaise: true,
            mrpPerPackPaise: true,
            quantityUnits: true,
            receipt: { select: { supplierId: true, supplierInvoiceNo: true, receivedDate: true } },
          },
        }),
      ]);
      const suppliers = await tx.pharmacySupplier.findMany({
        where: {
          tenantId: actor.tenantId,
          id: { in: [...new Set(rows.map((r) => r.receipt.supplierId))] },
        },
        select: { id: true, code: true, name: true },
      });
      const supplierOf = new Map(suppliers.map((s) => [s.id, s]));
      return {
        medicine,
        page,
        pageSize: C.historyPageSize,
        total,
        items: rows.map((r) => ({
          id: r.id,
          receivedDate: iso(r.receipt.receivedDate),
          supplier: supplierOf.get(r.receipt.supplierId) ?? {
            id: r.receipt.supplierId,
            code: null,
            name: null,
          },
          supplierInvoiceNo: r.receipt.supplierInvoiceNo,
          batchNumber: r.batchNumber,
          costPerPackPaise: r.costPerPackPaise,
          mrpPerPackPaise: r.mrpPerPackPaise,
          quantityUnits: r.quantityUnits,
        })),
      };
    });
  }
}
