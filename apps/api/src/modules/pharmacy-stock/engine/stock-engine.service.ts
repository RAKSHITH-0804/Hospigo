import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { TenantTx } from '../../../database/tenant-db';
import { isRealDate } from '../../opd-prices/local-date';
import { StockEngineError } from './stock-errors';
import { isExpired, isNearExpiry } from './stock-expiry';
import { lockMedicineBranch } from './stock-locks';
import { offsetPlan } from './stock-negative';
import {
  STOCK_LIMITS,
  computeReceiptLine,
  type EntryUnit,
  type ReceiptLineInput,
} from './stock-money';
import { financialYearOf } from './stock-time';

/**
 * The stock engine (Pharmacy P1-3). Module-agnostic on purpose: it takes a transaction, knows the batches and the
 * movements, and nothing about billing, prices, discounts, offers, prescriptions or screens, so Stores and
 * Inventory can use it later. Every change is a movement (the permanent record); the batch quantity is a cache
 * the database keeps. Every method takes an idempotency key, so a replay does nothing twice.
 */

export type StockCtx = {
  tenantId: string;
  branchId: string;
  userId: string;
  /** the HOSPITAL calendar day, YYYY-MM-DD (see stock-time.ts); the engine never reads the clock */
  today: string;
  /** days for "expiring soon" (the hospital setting; default 90) */
  expiringSoonDays?: number;
};

export type MovementReference = { type: string; id: string };

const DEFAULT_SOON_DAYS = 90;
const BATCH_NUMBER_PATTERN = /^[A-Z0-9][A-Z0-9._/ -]{0,39}$/;
const KEY_MIN = 8;
const KEY_MAX = 80;

export type ReceiveInput = {
  medicineId: string;
  batchNumber: string;
  /** YYYY-MM-DD, the last day the pack may be issued */
  expiryDate: string;
  quantityUnits: number;
  costPerPackPaise: number;
  mrpPerPackPaise: number;
  movementType?: 'PURCHASE' | 'TRANSFER_IN';
  receiptId?: string | null;
  reference?: MovementReference;
  reason?: string;
  idempotencyKey: string;
};
export type ReceiveResult = {
  batchId: string;
  movementId: string;
  quantityAfter: number;
  batchCreated: boolean;
  replay: boolean;
};

export type IssueInput = {
  medicineId: string;
  quantityUnits: number;
  movementType: 'SALE' | 'TRANSFER_OUT';
  reference?: MovementReference;
  reason?: string;
  idempotencyKey: string;
};
export type Allocation = {
  batchId: string;
  batchNumber: string;
  quantityUnits: number;
  expiryDate: string;
  nearExpiry: boolean;
  costPerPackPaise: number;
  mrpPerPackPaise: number;
};
export type IssueResult = { allocations: Allocation[]; replay: boolean };

export type OnHand = {
  sellableUnits: number;
  expiredUnits: number;
  totalUnits: number;
  earliestExpiry: string | null;
};

export type ReconcileRow = {
  batchId: string;
  branchId: string;
  medicineId: string;
  quantityOnHand: number;
  movementsSum: number;
  difference: number;
};

export type ReceiptLineRequest = ReceiptLineInput & {
  medicineId: string;
  batchNumber: string;
  expiryDate: string;
};
export type ReceiptRequest = {
  supplierId: string;
  supplierInvoiceNo: string;
  /** YYYY-MM-DD, not in the future (hospital day) */
  receivedDate: string;
  note?: string | null;
  idempotencyKey: string;
  lines: ReceiptLineRequest[];
  /** what the stock movements of this receipt point to (for example an opening-stock import) */
  reference?: MovementReference;
};
export type ReceiptLineResult = {
  lineNo: number;
  medicineId: string;
  batchId: string;
  movementId: string;
  batchNumber: string;
  expiryDate: string;
  enteredUnit: EntryUnit;
  enteredQuantity: number;
  freeQuantity: number;
  unitsPerPack: number;
  packsPerBox: number | null;
  paidUnits: number;
  freeUnits: number;
  quantityUnits: number;
  enteredPricePaise: number;
  lineTotalPaise: number;
  costPerPackPaise: number;
  mrpPerPackPaise: number;
};
export type ReceiptResult = {
  replay: boolean;
  receipt: {
    id: string;
    branchId: string;
    supplierId: string;
    supplierInvoiceNo: string;
    receivedDate: string;
    note: string | null;
    totalPaise: number;
    createdAt: Date;
    idempotencyKey: string;
  };
  lines: ReceiptLineResult[];
  /** Units of NEGATIVE stock this receipt cleared, per medicine (a sale had gone out before the goods were entered). */
  negativeCleared?: Array<{ medicineId: string; units: number }>;
};

type LockedBatch = {
  id: string;
  medicineId: string;
  batchNumber: string;
  expiryDate: string;
  unitsPerPack: number;
  packsPerBox: number | null;
  costPerPackPaise: number;
  mrpPerPackPaise: number;
  quantityOnHand: number;
};

const iso = (d: Date): string => d.toISOString().slice(0, 10);
const day = (s: string): Date => new Date(`${s}T00:00:00.000Z`);
const wholeAtLeast = (v: unknown, min: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min;

function checkKey(key: unknown): string {
  if (typeof key !== 'string' || key.length < KEY_MIN || key.length > KEY_MAX || /\s|#/.test(key)) {
    throw new StockEngineError('KEY_INVALID', 'idempotencyKey');
  }
  return key;
}

function checkReference(reference: MovementReference | undefined): void {
  if (!reference) return;
  if (
    typeof reference.type !== 'string' ||
    typeof reference.id !== 'string' ||
    reference.type.length < 1 ||
    reference.type.length > 40 ||
    reference.id.length < 1 ||
    reference.id.length > 64
  ) {
    throw new StockEngineError('REFERENCE_INVALID', 'reference');
  }
}

/** Trimmed and upper case; letters, digits and . _ / - and spaces, up to 40 characters. */
export function normalizeBatchNumber(raw: string): string {
  const value = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!BATCH_NUMBER_PATTERN.test(value)) {
    throw new StockEngineError('BATCH_NUMBER_INVALID', 'batchNumber');
  }
  return value;
}

const isUniqueViolation = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === 'P2002';
const targetOf = (error: unknown): string =>
  JSON.stringify((error as { meta?: unknown } | null)?.meta ?? '');

@Injectable()
export class StockEngine {
  // ------------------------------------------------------------------------------------ receive

  /** New stock into a batch (a purchase or an arrival). Creates the batch the first time, adds to it after. */
  async receive(tx: TenantTx, ctx: StockCtx, input: ReceiveInput): Promise<ReceiveResult> {
    checkKey(input.idempotencyKey);
    return this.receiveOne(tx, ctx, input);
  }

  /** The body of receive. A goods receipt calls it with its own line keys (`key#1` ...), which callers may not use. */
  private async receiveOne(
    tx: TenantTx,
    ctx: StockCtx,
    input: ReceiveInput,
  ): Promise<ReceiveResult> {
    const key = input.idempotencyKey;
    const type = input.movementType ?? 'PURCHASE';
    // a purchase is always part of a goods receipt (the database says the same)
    if (type === 'PURCHASE' && !input.receiptId)
      throw new StockEngineError('RECEIPT_REQUIRED', 'receiptId');
    if (
      !wholeAtLeast(input.quantityUnits, 1) ||
      input.quantityUnits > STOCK_LIMITS.maxUnitsPerLine
    ) {
      throw new StockEngineError('QUANTITY_INVALID', 'quantityUnits');
    }
    if (!wholeAtLeast(input.costPerPackPaise, 0))
      throw new StockEngineError('MONEY_INVALID', 'costPerPackPaise');
    if (!wholeAtLeast(input.mrpPerPackPaise, 1))
      throw new StockEngineError('MONEY_INVALID', 'mrpPerPackPaise');
    if (!isRealDate(input.expiryDate)) throw new StockEngineError('EXPIRY_INVALID', 'expiryDate');
    checkReference(input.reference);
    const batchNumber = normalizeBatchNumber(input.batchNumber);

    const replayed = await this.replayOf(
      tx,
      ctx,
      key,
      (m) => m.quantityDelta === input.quantityUnits && m.medicineId === input.medicineId,
    );
    if (replayed) {
      return {
        batchId: replayed.batchId,
        movementId: replayed.id,
        quantityAfter: replayed.quantityAfter,
        batchCreated: false,
        replay: true,
      };
    }

    // one at a time per hospital, branch and medicine (also against switching the medicine off)
    await lockMedicineBranch(tx, ctx.tenantId, ctx.branchId, input.medicineId);
    const again = await this.replayOf(tx, ctx, key, (m) => m.quantityDelta === input.quantityUnits);
    if (again) {
      return {
        batchId: again.batchId,
        movementId: again.id,
        quantityAfter: again.quantityAfter,
        batchCreated: false,
        replay: true,
      };
    }

    const medicine = await tx.medicine.findFirst({
      where: { id: input.medicineId, tenantId: ctx.tenantId },
      select: { id: true, active: true, unitsPerPack: true, packsPerBox: true },
    });
    if (!medicine) throw new StockEngineError('MEDICINE_NOT_FOUND', 'medicineId');
    if (!medicine.active) throw new StockEngineError('MEDICINE_INACTIVE', 'medicineId');
    const setting = await tx.pharmacyBranchMedicine.findUnique({
      where: {
        tenantId_branchId_medicineId: {
          tenantId: ctx.tenantId,
          branchId: ctx.branchId,
          medicineId: medicine.id,
        },
      },
    });
    if (setting && !setting.enabled)
      throw new StockEngineError('MEDICINE_OFF_FOR_BRANCH', 'medicineId');
    if (isExpired(input.expiryDate, ctx.today)) {
      throw new StockEngineError('EXPIRED_STOCK_CANNOT_BE_RECEIVED', 'expiry');
    }

    let batch = await tx.pharmacyStockBatch.findUnique({
      where: {
        tenantId_branchId_medicineId_batchNumber: {
          tenantId: ctx.tenantId,
          branchId: ctx.branchId,
          medicineId: medicine.id,
          batchNumber,
        },
      },
    });
    let batchCreated = false;
    if (batch) {
      if (iso(batch.expiryDate) !== input.expiryDate) {
        throw new StockEngineError('EXPIRY_MISMATCH', 'expiry', {
          batchExpiry: iso(batch.expiryDate),
        });
      }
      if (batch.mrpPerPackPaise !== input.mrpPerPackPaise) {
        throw new StockEngineError('MRP_MISMATCH', 'mrp', { batchMrpPaise: batch.mrpPerPackPaise });
      }
      if (
        batch.unitsPerPack !== medicine.unitsPerPack ||
        batch.packsPerBox !== medicine.packsPerBox
      ) {
        throw new StockEngineError('PACK_STRUCTURE_CHANGED', 'medicineId');
      }
    } else {
      batch = await tx.pharmacyStockBatch.create({
        data: {
          tenantId: ctx.tenantId,
          branchId: ctx.branchId,
          medicineId: medicine.id,
          batchNumber,
          expiryDate: day(input.expiryDate),
          unitsPerPack: medicine.unitsPerPack,
          packsPerBox: medicine.packsPerBox,
          // the batch keeps the cost of its FIRST receipt; every movement keeps its own
          costPerPackPaise: input.costPerPackPaise,
          mrpPerPackPaise: input.mrpPerPackPaise,
        },
      });
      batchCreated = true;
    }

    const movement = await tx.pharmacyStockMovement.create({
      data: {
        tenantId: ctx.tenantId,
        branchId: ctx.branchId,
        medicineId: medicine.id,
        batchId: batch.id,
        movementType: type,
        quantityDelta: input.quantityUnits,
        costPerPackPaise: input.costPerPackPaise,
        unitsPerPack: batch.unitsPerPack,
        reason: input.reason ?? null,
        receiptId: input.receiptId ?? null,
        referenceType: input.reference?.type ?? null,
        referenceId: input.reference?.id ?? null,
        createdBy: ctx.userId,
        idempotencyKey: key,
      },
    });
    return {
      batchId: batch.id,
      movementId: movement.id,
      quantityAfter: movement.quantityAfter,
      batchCreated,
      replay: false,
    };
  }

  // ------------------------------------------------------------------------------------ issue

  /**
   * Takes stock out of a medicine, earliest expiry first. Locks the batch rows in that order, skips expired
   * batches and batches with nothing left, and returns where the units came from. Not enough sellable stock is a
   * clean INSUFFICIENT_STOCK and nothing is written. Two issues for the last unit: one succeeds, one is refused.
   */
  async issue(tx: TenantTx, ctx: StockCtx, input: IssueInput): Promise<IssueResult> {
    const key = checkKey(input.idempotencyKey);
    if (
      !wholeAtLeast(input.quantityUnits, 1) ||
      input.quantityUnits > STOCK_LIMITS.maxUnitsPerLine
    ) {
      throw new StockEngineError('QUANTITY_INVALID', 'quantityUnits');
    }
    checkReference(input.reference);

    const replayed = await this.replaysOf(tx, ctx, key);
    if (replayed.length > 0) {
      const total = replayed.reduce((n, m) => n - m.quantityDelta, 0);
      if (
        total !== input.quantityUnits ||
        replayed.some((m) => m.medicineId !== input.medicineId)
      ) {
        throw new StockEngineError('IDEMPOTENCY_KEY_REUSED', 'idempotencyKey');
      }
      return { allocations: await this.allocationsOf(tx, ctx, replayed), replay: true };
    }

    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        batchNumber: string;
        expiryDate: string;
        quantityOnHand: number;
        unitsPerPack: number;
        costPerPackPaise: number;
        mrpPerPackPaise: number;
      }>
    >`SELECT id, batch_number AS "batchNumber", expiry_date::text AS "expiryDate",
             quantity_on_hand AS "quantityOnHand", units_per_pack AS "unitsPerPack",
             cost_per_pack_paise AS "costPerPackPaise", mrp_per_pack_paise AS "mrpPerPackPaise"
        FROM pharmacy_stock_batches
       WHERE tenant_id = ${ctx.tenantId} AND branch_id = ${ctx.branchId} AND medicine_id = ${input.medicineId}
         AND quantity_on_hand > 0 AND expiry_date >= ${ctx.today}::date
       ORDER BY expiry_date, created_at, id
         FOR UPDATE`;

    // the same key may have just finished in a request that held these locks: look again before writing
    const lateReplay = await this.replaysOf(tx, ctx, key);
    if (lateReplay.length > 0) {
      const total = lateReplay.reduce((n, m) => n - m.quantityDelta, 0);
      if (
        total !== input.quantityUnits ||
        lateReplay.some((m) => m.medicineId !== input.medicineId)
      ) {
        throw new StockEngineError('IDEMPOTENCY_KEY_REUSED', 'idempotencyKey');
      }
      return { allocations: await this.allocationsOf(tx, ctx, lateReplay), replay: true };
    }
    const available = rows.reduce((n, r) => n + r.quantityOnHand, 0);
    if (available < input.quantityUnits) {
      throw new StockEngineError('INSUFFICIENT_STOCK', 'quantityUnits', { available });
    }
    const soon = ctx.expiringSoonDays ?? DEFAULT_SOON_DAYS;
    const allocations: Allocation[] = [];
    let left = input.quantityUnits;
    let index = 0;
    for (const row of rows) {
      if (left === 0) break;
      const take = Math.min(left, row.quantityOnHand);
      index += 1;
      await tx.pharmacyStockMovement.create({
        data: {
          tenantId: ctx.tenantId,
          branchId: ctx.branchId,
          medicineId: input.medicineId,
          batchId: row.id,
          movementType: input.movementType,
          quantityDelta: -take,
          costPerPackPaise: row.costPerPackPaise,
          unitsPerPack: row.unitsPerPack,
          reason: input.reason ?? null,
          referenceType: input.reference?.type ?? null,
          referenceId: input.reference?.id ?? null,
          createdBy: ctx.userId,
          idempotencyKey: `${key}#${index}`,
        },
      });
      allocations.push({
        batchId: row.id,
        batchNumber: row.batchNumber,
        quantityUnits: take,
        expiryDate: row.expiryDate,
        nearExpiry: isNearExpiry(row.expiryDate, ctx.today, soon),
        costPerPackPaise: row.costPerPackPaise,
        mrpPerPackPaise: row.mrpPerPackPaise,
      });
      left -= take;
    }
    return { allocations, replay: false };
  }

  /** Takes stock out of ONE named batch: a supplier return, a write-off, or stock that expired. */
  async issueFromBatch(
    tx: TenantTx,
    ctx: StockCtx,
    input: {
      batchId: string;
      quantityUnits: number;
      movementType: 'SUPPLIER_RETURN' | 'WRITE_OFF' | 'EXPIRED';
      reason?: string;
      reference?: MovementReference;
      idempotencyKey: string;
    },
  ): Promise<{ movementId: string; quantityAfter: number; replay: boolean }> {
    const key = checkKey(input.idempotencyKey);
    if (!wholeAtLeast(input.quantityUnits, 1))
      throw new StockEngineError('QUANTITY_INVALID', 'quantityUnits');
    checkReference(input.reference);
    const reason = input.reason?.trim() ?? '';
    if (input.movementType === 'WRITE_OFF' && reason === '')
      throw new StockEngineError('REASON_REQUIRED', 'reason');
    const replayed = await this.replayOf(
      tx,
      ctx,
      key,
      (m) =>
        m.batchId === input.batchId &&
        m.quantityDelta === -input.quantityUnits &&
        m.movementType === input.movementType,
    );
    if (replayed)
      return { movementId: replayed.id, quantityAfter: replayed.quantityAfter, replay: true };
    const batch = await this.lockBatch(tx, ctx, input.batchId);
    if (batch.quantityOnHand < input.quantityUnits) {
      throw new StockEngineError('INSUFFICIENT_STOCK', 'quantityUnits', {
        available: batch.quantityOnHand,
      });
    }
    const movement = await this.writeMovement(
      tx,
      ctx,
      batch,
      input.movementType,
      -input.quantityUnits,
      key,
      {
        reason: reason || null,
        reference: input.reference,
      },
    );
    return { movementId: movement.id, quantityAfter: movement.quantityAfter, replay: false };
  }

  /**
   * A sale out of ONE named batch (the pharmacist picked it, or the counter suggested it). The batch is locked, must
   * still hold the units and must not expire before `minExpiry` (the first day it may still be sold: the caller works
   * it out from the expiry stop window). Idempotent by key. Not enough units is INSUFFICIENT_STOCK, nothing written.
   */
  async sellFromBatch(
    tx: TenantTx,
    ctx: StockCtx,
    input: {
      batchId: string;
      quantityUnits: number;
      minExpiry: string;
      reference?: MovementReference;
      idempotencyKey: string;
      /**
       * The sale is short of entered stock: the batch may go below 0 (negative stock) and may sit inside the expiry stop
       * window. Only the sale service sets it, and never for Schedule H1 or X. Expired stock is still refused.
       */
      allowShortfall?: boolean;
    },
  ): Promise<{ movementId: string; quantityAfter: number; replay: boolean }> {
    const key = checkKey(input.idempotencyKey);
    if (
      !wholeAtLeast(input.quantityUnits, 1) ||
      input.quantityUnits > STOCK_LIMITS.maxUnitsPerLine
    ) {
      throw new StockEngineError('QUANTITY_INVALID', 'quantityUnits');
    }
    checkReference(input.reference);
    const replayed = await this.replayOf(
      tx,
      ctx,
      key,
      (m) =>
        m.batchId === input.batchId &&
        m.quantityDelta === -input.quantityUnits &&
        m.movementType === 'SALE',
    );
    if (replayed) {
      return { movementId: replayed.id, quantityAfter: replayed.quantityAfter, replay: true };
    }
    const batch = await this.lockBatch(tx, ctx, input.batchId);
    if (batch.expiryDate < ctx.today) throw new StockEngineError('BATCH_EXPIRED', 'batchId');
    if (!input.allowShortfall && batch.expiryDate < input.minExpiry) {
      throw new StockEngineError('BATCH_TOO_NEAR_EXPIRY', 'batchId', {
        expiryDate: batch.expiryDate,
      });
    }
    if (!input.allowShortfall && batch.quantityOnHand < input.quantityUnits) {
      throw new StockEngineError('INSUFFICIENT_STOCK', 'quantityUnits', {
        available: batch.quantityOnHand,
      });
    }
    const movement = await this.writeMovement(tx, ctx, batch, 'SALE', -input.quantityUnits, key, {
      reference: input.reference,
    });
    return { movementId: movement.id, quantityAfter: movement.quantityAfter, replay: false };
  }

  /**
   * After a receipt: the received units fill the NEGATIVE batches of the medicine first (nearest expiry first), only as
   * far as the receipt covers. Two ADJUSTMENT movements per batch, in the same transaction as the receipt: minus on the
   * new batch, plus on the negative one, so the ledger of each batch still adds up. The caller holds the medicine lock.
   */
  private async offsetNegatives(
    tx: TenantTx,
    ctx: StockCtx,
    input: {
      medicineId: string;
      newBatchId: string;
      receivedUnits: number;
      receiptId: string;
      invoice: string;
      key: string;
    },
  ): Promise<number> {
    const negatives = await tx.$queryRaw<
      Array<{ id: string; quantityOnHand: number; expiryDate: string; createdAt: Date }>
    >`SELECT id, quantity_on_hand AS "quantityOnHand", expiry_date::text AS "expiryDate", created_at AS "createdAt"
        FROM pharmacy_stock_batches
       WHERE tenant_id = ${ctx.tenantId} AND branch_id = ${ctx.branchId}
         AND medicine_id = ${input.medicineId} AND quantity_on_hand < 0 AND id <> ${input.newBatchId}
       ORDER BY expiry_date, created_at, id
         FOR UPDATE`;
    const plan = offsetPlan(input.receivedUnits, negatives);
    let cleared = 0;
    for (const [n, step] of plan.entries()) {
      const reason = `Negative stock cleared by receipt ${input.invoice}`.slice(0, 300);
      const reference = { type: 'GOODS_RECEIPT', id: input.receiptId };
      const fresh = await this.lockBatch(tx, ctx, input.newBatchId);
      await this.writeMovement(
        tx,
        ctx,
        fresh,
        'ADJUSTMENT',
        -step.units,
        `${input.key}#o${n + 1}a`,
        {
          reason,
          reference,
        },
      );
      const old = await this.lockBatch(tx, ctx, step.batchId);
      await this.writeMovement(tx, ctx, old, 'ADJUSTMENT', step.units, `${input.key}#o${n + 1}b`, {
        reason,
        reference,
      });
      cleared += step.units;
    }
    return cleared;
  }

  /** A write-off or expired stock taken out of one batch (a reason is required for a write-off). */
  async writeOff(
    tx: TenantTx,
    ctx: StockCtx,
    input: {
      batchId: string;
      quantityUnits: number;
      reason: string;
      kind: 'WRITE_OFF' | 'EXPIRED';
      idempotencyKey: string;
    },
  ) {
    return this.issueFromBatch(tx, ctx, {
      batchId: input.batchId,
      quantityUnits: input.quantityUnits,
      movementType: input.kind,
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
    });
  }

  // ------------------------------------------------------------------------------------ restore, adjust

  /**
   * Puts units back into the batches an issue took them from (a customer return that can be sold again).
   * One RETURN movement per allocation.
   */
  async restore(
    tx: TenantTx,
    ctx: StockCtx,
    input: {
      allocations: Array<{ batchId: string; quantityUnits: number }>;
      reference?: MovementReference;
      reason?: string;
      idempotencyKey: string;
    },
  ): Promise<{
    movements: Array<{ movementId: string; batchId: string; quantityAfter: number }>;
    replay: boolean;
  }> {
    const key = checkKey(input.idempotencyKey);
    checkReference(input.reference);
    const ids = input.allocations.map((a) => a.batchId);
    if (
      input.allocations.length === 0 ||
      new Set(ids).size !== ids.length ||
      input.allocations.some((a) => !wholeAtLeast(a.quantityUnits, 1))
    ) {
      throw new StockEngineError('QUANTITY_INVALID', 'allocations');
    }
    const replayed = await this.replaysOf(tx, ctx, key);
    if (replayed.length > 0) {
      const sameShape =
        replayed.length === input.allocations.length &&
        replayed.every((m) =>
          input.allocations.some(
            (a) => a.batchId === m.batchId && a.quantityUnits === m.quantityDelta,
          ),
        );
      if (!sameShape) throw new StockEngineError('IDEMPOTENCY_KEY_REUSED', 'idempotencyKey');
      return {
        movements: replayed.map((m) => ({
          movementId: m.id,
          batchId: m.batchId,
          quantityAfter: m.quantityAfter,
        })),
        replay: true,
      };
    }
    const movements: Array<{ movementId: string; batchId: string; quantityAfter: number }> = [];
    // batches are locked in id order, so two restores never wait on each other in a circle
    const ordered = [...input.allocations].sort((a, b) => (a.batchId < b.batchId ? -1 : 1));
    for (const [i, allocation] of ordered.entries()) {
      const batch = await this.lockBatch(tx, ctx, allocation.batchId);
      const movement = await this.writeMovement(
        tx,
        ctx,
        batch,
        'RETURN',
        allocation.quantityUnits,
        `${key}#${i + 1}`,
        {
          reason: input.reason?.trim() || null,
          reference: input.reference,
        },
      );
      movements.push({
        movementId: movement.id,
        batchId: batch.id,
        quantityAfter: movement.quantityAfter,
      });
    }
    return { movements, replay: false };
  }

  /** A correction of one batch, plus or minus, with a written reason. */
  async adjust(
    tx: TenantTx,
    ctx: StockCtx,
    input: {
      batchId: string;
      delta: number;
      reason: string;
      idempotencyKey: string;
      reference?: MovementReference;
      /** When given, the correction is refused (BATCH_MOVED) if the locked batch no longer holds exactly this quantity. */
      expectedQuantity?: number;
    },
  ): Promise<{ movementId: string; quantityAfter: number; replay: boolean }> {
    const key = checkKey(input.idempotencyKey);
    checkReference(input.reference);
    if (typeof input.delta !== 'number' || !Number.isInteger(input.delta) || input.delta === 0) {
      throw new StockEngineError('QUANTITY_INVALID', 'delta');
    }
    if (Math.abs(input.delta) > STOCK_LIMITS.maxUnitsPerLine)
      throw new StockEngineError('QUANTITY_INVALID', 'delta');
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (reason === '') throw new StockEngineError('REASON_REQUIRED', 'reason');
    if (reason.length > 300) throw new StockEngineError('REASON_REQUIRED', 'reason');
    const replayed = await this.replayOf(
      tx,
      ctx,
      key,
      (m) =>
        m.batchId === input.batchId &&
        m.quantityDelta === input.delta &&
        m.movementType === 'ADJUSTMENT',
    );
    if (replayed)
      return { movementId: replayed.id, quantityAfter: replayed.quantityAfter, replay: true };
    const batch = await this.lockBatch(tx, ctx, input.batchId);
    if (input.expectedQuantity !== undefined && batch.quantityOnHand !== input.expectedQuantity) {
      throw new StockEngineError('BATCH_MOVED', 'expectedQuantity', {
        available: batch.quantityOnHand,
      });
    }
    if (batch.quantityOnHand + input.delta < 0) {
      throw new StockEngineError('INSUFFICIENT_STOCK', 'delta', {
        available: batch.quantityOnHand,
      });
    }
    const movement = await this.writeMovement(tx, ctx, batch, 'ADJUSTMENT', input.delta, key, {
      reason,
      reference: input.reference,
    });
    return { movementId: movement.id, quantityAfter: movement.quantityAfter, replay: false };
  }

  // ------------------------------------------------------------------------------------ read

  /** What is on the shelf for a medicine in this branch: sellable, expired and total, and the earliest expiry. */
  async onHand(tx: TenantTx, ctx: StockCtx, input: { medicineId: string }): Promise<OnHand> {
    const rows = await tx.$queryRaw<
      Array<{ sellable: number; expired: number; total: number; earliest: string | null }>
    >`SELECT coalesce(sum(quantity_on_hand) FILTER (WHERE expiry_date >= ${ctx.today}::date), 0)::int AS sellable,
             coalesce(sum(quantity_on_hand) FILTER (WHERE expiry_date < ${ctx.today}::date), 0)::int AS expired,
             coalesce(sum(quantity_on_hand), 0)::int AS total,
             (min(expiry_date) FILTER (WHERE quantity_on_hand > 0))::text AS earliest
        FROM pharmacy_stock_batches
       WHERE tenant_id = ${ctx.tenantId} AND branch_id = ${ctx.branchId} AND medicine_id = ${input.medicineId}`;
    const r = rows[0]!;
    return {
      sellableUnits: r.sellable,
      expiredUnits: r.expired,
      totalUnits: r.total,
      earliestExpiry: r.earliest,
    };
  }

  /** Every batch whose cache differs from the sum of its movements (an empty list is the healthy answer). */
  async reconcile(
    tx: TenantTx,
    ctx: { tenantId: string },
    input: { branchId?: string } = {},
  ): Promise<ReconcileRow[]> {
    const rows = await tx.$queryRaw<
      ReconcileRow[]
    >`SELECT batch_id AS "batchId", branch_id AS "branchId",
             medicine_id AS "medicineId", quantity_on_hand AS "quantityOnHand",
             movements_sum AS "movementsSum", difference
        FROM pharmacy_stock_reconcile
       WHERE tenant_id = ${ctx.tenantId} AND difference <> 0
         AND (${input.branchId ?? null}::text IS NULL OR branch_id = ${input.branchId ?? null})
       ORDER BY batch_id`;
    return rows;
  }

  // ------------------------------------------------------------------------------------ goods receipt

  /**
   * Books goods in from a supplier: one receipt, its lines, one PURCHASE movement per line. A repeat of the same
   * key and content returns the same receipt (replay); the same key with other content is refused. The same
   * supplier invoice number twice in one financial year (April to March) is refused. Everything is all or nothing.
   */
  async receiveGoods(tx: TenantTx, ctx: StockCtx, request: ReceiptRequest): Promise<ReceiptResult> {
    const key = checkKey(request.idempotencyKey);
    const invoice =
      typeof request.supplierInvoiceNo === 'string' ? request.supplierInvoiceNo.trim() : '';
    if (invoice.length < 1 || invoice.length > 60)
      throw new StockEngineError('INVOICE_INVALID', 'supplierInvoiceNo');
    if (!isRealDate(request.receivedDate) || request.receivedDate > ctx.today) {
      throw new StockEngineError('DATE_INVALID', 'receivedDate');
    }
    const note = request.note?.trim() ? request.note.trim() : null;
    if (note && note.length > 300) throw new StockEngineError('INVOICE_INVALID', 'note');
    checkReference(request.reference);
    if (!Array.isArray(request.lines) || request.lines.length === 0)
      throw new StockEngineError('NO_LINES', 'lines');
    if (request.lines.length > STOCK_LIMITS.maxLines)
      throw new StockEngineError('TOO_MANY_LINES', 'lines');

    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          branchId: ctx.branchId,
          supplierId: request.supplierId,
          invoice: invoice.toLowerCase(),
          receivedDate: request.receivedDate,
          note,
          reference: request.reference ?? null,
          lines: request.lines.map((l) => ({
            medicineId: l.medicineId,
            batchNumber:
              typeof l.batchNumber === 'string'
                ? l.batchNumber.trim().toUpperCase()
                : l.batchNumber,
            expiryDate: l.expiryDate,
            enteredUnit: l.enteredUnit,
            enteredQuantity: l.enteredQuantity,
            freeQuantity: l.freeQuantity,
            enteredPricePaise: l.enteredPricePaise,
            mrpPerPackPaise: l.mrpPerPackPaise,
          })),
        }),
      )
      .digest('hex');

    const existing = await tx.pharmacyGoodsReceipt.findUnique({
      where: { tenantId_idempotencyKey: { tenantId: ctx.tenantId, idempotencyKey: key } },
    });
    if (existing) {
      if (existing.requestHash !== requestHash)
        throw new StockEngineError('IDEMPOTENCY_KEY_REUSED', 'idempotencyKey');
      return this.loadReceipt(tx, ctx, existing.id, true);
    }

    const supplier = await tx.pharmacySupplier.findFirst({
      where: { id: request.supplierId, tenantId: ctx.tenantId },
      select: { id: true, active: true },
    });
    if (!supplier) throw new StockEngineError('SUPPLIER_NOT_FOUND', 'supplierId');
    if (!supplier.active) throw new StockEngineError('SUPPLIER_INACTIVE', 'supplierId');

    const financialYear = financialYearOf(request.receivedDate);
    const sameInvoice = await tx.pharmacyGoodsReceipt.findFirst({
      where: {
        tenantId: ctx.tenantId,
        supplierId: supplier.id,
        invoiceNoKey: invoice.toLowerCase(),
        financialYear,
      },
      select: { id: true },
    });
    if (sameInvoice) throw new StockEngineError('DUPLICATE_INVOICE', 'supplierInvoiceNo');

    // arithmetic of every line first (nothing is written if one line is wrong)
    const medicineIds = [...new Set(request.lines.map((l) => l.medicineId))];
    const medicines = await tx.medicine.findMany({
      where: { tenantId: ctx.tenantId, id: { in: medicineIds } },
      select: { id: true, unitsPerPack: true, packsPerBox: true },
    });
    const byId = new Map(medicines.map((m) => [m.id, m]));
    const seen = new Set<string>();
    let totalPaise = 0;
    const computed = request.lines.map((line, i) => {
      const medicine = byId.get(line.medicineId);
      if (!medicine) throw new StockEngineError('MEDICINE_NOT_FOUND', `lines.${i}.medicineId`);
      let batchNumber: string;
      try {
        batchNumber = normalizeBatchNumber(line.batchNumber);
      } catch (error) {
        if (error instanceof StockEngineError) {
          throw new StockEngineError(error.code, `lines.${i}.batchNumber`, error.details);
        }
        throw error;
      }
      const pair = `${medicine.id}|${batchNumber}`;
      if (seen.has(pair))
        throw new StockEngineError('DUPLICATE_BATCH_IN_RECEIPT', `lines.${i}.batchNumber`);
      seen.add(pair);
      try {
        const math = computeReceiptLine(medicine, {
          ...line,
          freeQuantity: line.freeQuantity ?? 0,
        });
        totalPaise += math.lineTotalPaise;
        return { line, medicine, batchNumber, math };
      } catch (error) {
        if (error instanceof StockEngineError) {
          throw new StockEngineError(
            error.code,
            `lines.${i}.${error.field ?? 'line'}`,
            error.details,
          );
        }
        throw error;
      }
    });
    if (totalPaise > STOCK_LIMITS.maxTotalPaise)
      throw new StockEngineError('RECEIPT_TOO_LARGE', 'lines');

    // locks in id order (two receipts with the same medicines never wait on each other in a circle)
    for (const id of [...medicineIds].sort()) {
      await lockMedicineBranch(tx, ctx.tenantId, ctx.branchId, id);
    }

    let receiptId: string;
    try {
      const header = await tx.pharmacyGoodsReceipt.create({
        data: {
          tenantId: ctx.tenantId,
          branchId: ctx.branchId,
          supplierId: supplier.id,
          supplierInvoiceNo: invoice,
          invoiceNoKey: invoice.toLowerCase(),
          financialYear,
          receivedDate: day(request.receivedDate),
          note,
          totalPaise,
          createdBy: ctx.userId,
          idempotencyKey: key,
          requestHash,
        },
        select: { id: true },
      });
      receiptId = header.id;
    } catch (error) {
      if (isUniqueViolation(error)) {
        // the same key or the same invoice arrived at the same moment; the transaction is over, so say which
        throw new StockEngineError(
          targetOf(error).includes('invoice') ? 'DUPLICATE_INVOICE' : 'IDEMPOTENCY_RACE',
        );
      }
      throw error;
    }

    const negativeCleared: Array<{ medicineId: string; units: number }> = [];
    for (const [i, item] of computed.entries()) {
      const lineNo = i + 1;
      const moved = await this.receiveOne(tx, ctx, {
        medicineId: item.medicine.id,
        batchNumber: item.batchNumber,
        expiryDate: item.line.expiryDate,
        quantityUnits: item.math.quantityUnits,
        costPerPackPaise: item.math.costPerPackPaise,
        mrpPerPackPaise: item.math.mrpPerPackPaise,
        movementType: 'PURCHASE',
        receiptId,
        reference: request.reference,
        idempotencyKey: `${key}#${lineNo}`,
      }).catch((error: unknown) => {
        if (error instanceof StockEngineError) {
          throw new StockEngineError(
            error.code,
            `lines.${i}.${error.field ?? 'line'}`,
            error.details,
          );
        }
        throw error;
      });
      const cleared = await this.offsetNegatives(tx, ctx, {
        medicineId: item.medicine.id,
        newBatchId: moved.batchId,
        receivedUnits: item.math.quantityUnits,
        receiptId,
        invoice,
        key: `${key}#${lineNo}`,
      });
      if (cleared > 0) negativeCleared.push({ medicineId: item.medicine.id, units: cleared });
      await tx.pharmacyGoodsReceiptLine.create({
        data: {
          tenantId: ctx.tenantId,
          receiptId,
          lineNo,
          medicineId: item.medicine.id,
          batchId: moved.batchId,
          movementId: moved.movementId,
          batchNumber: item.batchNumber,
          expiryDate: day(item.line.expiryDate),
          enteredUnit: item.line.enteredUnit,
          enteredQuantity: item.line.enteredQuantity,
          freeQuantity: item.line.freeQuantity ?? 0,
          unitsPerPack: item.medicine.unitsPerPack,
          packsPerBox: item.medicine.packsPerBox,
          paidUnits: item.math.paidUnits,
          freeUnits: item.math.freeUnits,
          quantityUnits: item.math.quantityUnits,
          enteredPricePaise: item.line.enteredPricePaise,
          lineTotalPaise: item.math.lineTotalPaise,
          costPerPackPaise: item.math.costPerPackPaise,
          mrpPerPackPaise: item.math.mrpPerPackPaise,
        },
      });
    }
    const done = await this.loadReceipt(tx, ctx, receiptId, false);
    return negativeCleared.length > 0 ? { ...done, negativeCleared } : done;
  }

  private async loadReceipt(
    tx: TenantTx,
    ctx: StockCtx,
    id: string,
    replay: boolean,
  ): Promise<ReceiptResult> {
    const receipt = await tx.pharmacyGoodsReceipt.findFirstOrThrow({
      where: { id, tenantId: ctx.tenantId },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    return {
      replay,
      receipt: {
        id: receipt.id,
        branchId: receipt.branchId,
        supplierId: receipt.supplierId,
        supplierInvoiceNo: receipt.supplierInvoiceNo,
        receivedDate: iso(receipt.receivedDate),
        note: receipt.note,
        totalPaise: receipt.totalPaise,
        createdAt: receipt.createdAt,
        idempotencyKey: receipt.idempotencyKey,
      },
      lines: receipt.lines.map((l) => ({
        lineNo: l.lineNo,
        medicineId: l.medicineId,
        batchId: l.batchId,
        movementId: l.movementId,
        batchNumber: l.batchNumber,
        expiryDate: iso(l.expiryDate),
        enteredUnit: l.enteredUnit,
        enteredQuantity: l.enteredQuantity,
        freeQuantity: l.freeQuantity,
        unitsPerPack: l.unitsPerPack,
        packsPerBox: l.packsPerBox,
        paidUnits: l.paidUnits,
        freeUnits: l.freeUnits,
        quantityUnits: l.quantityUnits,
        enteredPricePaise: l.enteredPricePaise,
        lineTotalPaise: l.lineTotalPaise,
        costPerPackPaise: l.costPerPackPaise,
        mrpPerPackPaise: l.mrpPerPackPaise,
      })),
    };
  }

  // ------------------------------------------------------------------------------------ helpers

  private async lockBatch(tx: TenantTx, ctx: StockCtx, batchId: string): Promise<LockedBatch> {
    const rows = await tx.$queryRaw<LockedBatch[]>`SELECT id, medicine_id AS "medicineId",
             batch_number AS "batchNumber", expiry_date::text AS "expiryDate",
             units_per_pack AS "unitsPerPack", packs_per_box AS "packsPerBox",
             cost_per_pack_paise AS "costPerPackPaise", mrp_per_pack_paise AS "mrpPerPackPaise",
             quantity_on_hand AS "quantityOnHand"
        FROM pharmacy_stock_batches
       WHERE tenant_id = ${ctx.tenantId} AND branch_id = ${ctx.branchId} AND id = ${batchId}
         FOR UPDATE`;
    const batch = rows[0];
    if (!batch) throw new StockEngineError('BATCH_NOT_FOUND', 'batchId');
    return batch;
  }

  private writeMovement(
    tx: TenantTx,
    ctx: StockCtx,
    batch: LockedBatch,
    type: 'SUPPLIER_RETURN' | 'WRITE_OFF' | 'EXPIRED' | 'RETURN' | 'ADJUSTMENT' | 'SALE',
    delta: number,
    key: string,
    extra: { reason?: string | null; reference?: MovementReference },
  ) {
    return tx.pharmacyStockMovement.create({
      data: {
        tenantId: ctx.tenantId,
        branchId: ctx.branchId,
        medicineId: batch.medicineId,
        batchId: batch.id,
        movementType: type,
        quantityDelta: delta,
        costPerPackPaise: batch.costPerPackPaise,
        unitsPerPack: batch.unitsPerPack,
        reason: extra.reason ?? null,
        referenceType: extra.reference?.type ?? null,
        referenceId: extra.reference?.id ?? null,
        createdBy: ctx.userId,
        idempotencyKey: key,
      },
    });
  }

  /** The earlier movement of this exact key, if it matches what is asked now (else the key was reused). */
  private async replayOf(
    tx: TenantTx,
    ctx: StockCtx,
    key: string,
    matches: (m: {
      id: string;
      batchId: string;
      medicineId: string;
      quantityDelta: number;
      quantityAfter: number;
      movementType: string;
    }) => boolean,
  ) {
    const found = await tx.pharmacyStockMovement.findUnique({
      where: { tenantId_idempotencyKey: { tenantId: ctx.tenantId, idempotencyKey: key } },
    });
    if (!found) return null;
    if (!matches(found)) throw new StockEngineError('IDEMPOTENCY_KEY_REUSED', 'idempotencyKey');
    return found;
  }

  /** The movements of a key that was spread over several batches (`key#1`, `key#2` ...), in order. */
  private async replaysOf(tx: TenantTx, ctx: StockCtx, key: string) {
    const rows = await tx.pharmacyStockMovement.findMany({
      where: { tenantId: ctx.tenantId, idempotencyKey: { startsWith: `${key}#` } },
    });
    return rows.sort(
      (a, b) => Number(a.idempotencyKey.split('#')[1]) - Number(b.idempotencyKey.split('#')[1]),
    );
  }

  private async allocationsOf(
    tx: TenantTx,
    ctx: StockCtx,
    movements: Array<{ batchId: string; quantityDelta: number }>,
  ): Promise<Allocation[]> {
    const batches = await tx.pharmacyStockBatch.findMany({
      where: { tenantId: ctx.tenantId, id: { in: movements.map((m) => m.batchId) } },
    });
    const byId = new Map(batches.map((b) => [b.id, b]));
    const soon = ctx.expiringSoonDays ?? DEFAULT_SOON_DAYS;
    return movements.map((m) => {
      const b = byId.get(m.batchId)!;
      return {
        batchId: b.id,
        batchNumber: b.batchNumber,
        quantityUnits: -m.quantityDelta,
        expiryDate: iso(b.expiryDate),
        nearExpiry: isNearExpiry(iso(b.expiryDate), ctx.today, soon),
        costPerPackPaise: b.costPerPackPaise,
        mrpPerPackPaise: b.mrpPerPackPaise,
      };
    });
  }
}
