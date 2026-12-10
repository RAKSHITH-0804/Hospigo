import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { PharmacyNoticesService } from '../pharmacy-notices/pharmacy-notices.service';
import { breakdownUnits } from '../pharmacy-stock/engine/stock-display';
import { StockEngine, type StockCtx } from '../pharmacy-stock/engine/stock-engine.service';
import { StockEngineError } from '../pharmacy-stock/engine/stock-errors';
import { hospitalToday, hospitalZone, isoDate as iso } from '../pharmacy-stock/engine/stock-time';
import {
  PharmacyErrorCode,
  invalid,
  notFound,
  parsed,
  pharmacyError,
} from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { asHttp } from '../pharmacy-stock/pharmacy-stock-api.errors';
import {
  PHARMACY_ACTIONS_AUDIT as AUDIT,
  PHARMACY_ACTIONS_CONFIG as C,
  PHARMACY_NOTICE_KINDS as KIND,
  type AuditStatus,
} from './pharmacy-stock-actions.config';
import {
  parseAuditStart,
  parseCounts,
  parseDisposal,
  parseSupplierReturn,
  parseWriteOff,
} from './pharmacy-stock-actions.rules';
import { PHARMACY_JOB_TIMEOUT_MS } from '../pharmacy-stock/pharmacy-stock.config';

const LONG_JOB = { timeoutMs: PHARMACY_JOB_TIMEOUT_MS.standard } as const;
const conflictAt = (reason: string, field?: string, extra?: Record<string, unknown>): never => {
  throw pharmacyError(409, PharmacyErrorCode.CONFLICT, {
    reason,
    ...(field ? { field } : {}),
    ...(extra ?? {}),
  });
};
/** 'C','F' -> ['C','D','E','F'] (the first letters of medicine names a selection covers). */
const lettersBetween = (from: string, to: string): string[] => {
  const a = from.toUpperCase().charCodeAt(0);
  const b = to.toUpperCase().charCodeAt(0);
  const out: string[] = [];
  for (let c = Math.min(a, b); c <= Math.max(a, b); c++) out.push(String.fromCharCode(c));
  return out;
};
const keyOk = (key: string): boolean => key.length >= 8 && key.length <= 70 && !/\s|#/.test(key);

async function onLine<T>(index: number, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof StockEngineError) {
      return asHttp(() =>
        Promise.reject(
          new StockEngineError(
            error.code,
            `lines.${index}.${error.field ?? 'line'}`,
            error.details,
          ),
        ),
      );
    }
    throw error;
  }
}

/**
 * The stock actions of the Pharmacy that are not receiving or selling: write off a batch (reason required), dispose of
 * expired stock, return stock to a supplier (kept apart from a write-off), and the stock audit (count sheet,
 * differences, approve as adjustments). Every stock change goes through the stock engine; every action writes a notice
 * for the branch (the admins are told) and an audit row with counts and words only. Hospital, branch and user come
 * from the token only.
 */
@Injectable()
export class PharmacyStockActionsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly engine: StockEngine,
    private readonly notices: PharmacyNoticesService,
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

  private async notice(
    tx: TenantTx,
    actor: PharmacyActor,
    kind: string,
    reference: { type: string; id: string },
    details: Record<string, number>,
  ) {
    await this.notices.create(tx, {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      kind,
      reference,
      details,
    });
  }

  /** The batch of THIS branch (another branch's batch is "not found"), with its medicine. */
  private async batchOf(tx: TenantTx, actor: PharmacyActor, id: string) {
    const batch = await tx.pharmacyStockBatch.findFirst({
      where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
      select: {
        id: true,
        batchNumber: true,
        expiryDate: true,
        quantityOnHand: true,
        medicineId: true,
        unitsPerPack: true,
        packsPerBox: true,
        medicine: { select: { name: true, code: true } },
      },
    });
    return batch ?? notFound();
  }

  private moved(
    batch: { batchNumber: string; medicine: { name: string; code: string } },
    after: number,
  ) {
    return {
      batchNumber: batch.batchNumber,
      medicineName: batch.medicine.name,
      quantityAfter: after,
    };
  }

  // ------------------------------------------------------------------------------------------ write-off and disposal

  /** Takes units out of ONE batch as a write-off (damaged, lost). The reason is required. */
  async writeOff(actor: PharmacyActor, body: unknown, headerKey: string | null) {
    const input = parsed(() => parseWriteOff(body));
    const key = headerKey ?? input.idempotencyKey;
    if (!key) return invalid('idempotencyKey', 'KEY_REQUIRED');
    if (!keyOk(key)) return invalid('idempotencyKey', 'KEY_INVALID');
    return this.tenantDb.withTenant(async (tx) => {
      const ctx = await this.ctxOf(tx, actor);
      const batch = await this.batchOf(tx, actor, input.batchId);
      const done = await asHttp(() =>
        this.engine.writeOff(tx, ctx, {
          batchId: batch.id,
          quantityUnits: input.quantityUnits,
          reason: input.reason,
          kind: 'WRITE_OFF',
          idempotencyKey: key,
        }),
      );
      if (!done.replay) {
        await this.audit(tx, actor, AUDIT.writeOff, batch.id, 'Pharmacy stock written off', {
          kind: 'WRITE_OFF',
          units: input.quantityUnits,
        });
        await this.notice(
          tx,
          actor,
          KIND.writeOff,
          { type: 'BATCH', id: batch.id },
          {
            units: input.quantityUnits,
            batches: 1,
          },
        );
      }
      return {
        replay: done.replay,
        movementId: done.movementId,
        ...this.moved(batch, done.quantityAfter),
      };
    });
  }

  /** Takes expired stock off the shelf (all that is left in the batch, or a part). Only an expired batch qualifies. */
  async dispose(actor: PharmacyActor, body: unknown, headerKey: string | null) {
    const input = parsed(() => parseDisposal(body));
    const key = headerKey ?? input.idempotencyKey;
    if (!key) return invalid('idempotencyKey', 'KEY_REQUIRED');
    if (!keyOk(key)) return invalid('idempotencyKey', 'KEY_INVALID');
    return this.tenantDb.withTenant(async (tx) => {
      const ctx = await this.ctxOf(tx, actor);
      const batch = await this.batchOf(tx, actor, input.batchId);
      // a replay of a finished disposal answers with the movement it made (the batch is empty by then)
      const same = await tx.pharmacyStockMovement.findFirst({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, idempotencyKey: key },
        select: { id: true, quantityDelta: true },
      });
      if (!same) {
        if (iso(batch.expiryDate) >= ctx.today) return conflictAt('NOT_EXPIRED');
        if (batch.quantityOnHand < 1) return conflictAt('NOTHING_TO_DISPOSE');
      }
      // a replay asks for what the first call took (the batch is empty by now)
      const units = same ? -same.quantityDelta : (input.quantityUnits ?? batch.quantityOnHand);
      const done = await asHttp(() =>
        this.engine.writeOff(tx, ctx, {
          batchId: batch.id,
          quantityUnits: units,
          reason: input.reason ?? C.disposalReason,
          kind: 'EXPIRED',
          idempotencyKey: key,
        }),
      );
      if (!done.replay) {
        await this.audit(tx, actor, AUDIT.disposal, batch.id, 'Pharmacy expired stock disposed', {
          kind: 'DISPOSAL',
          units,
        });
        await this.notice(
          tx,
          actor,
          KIND.disposal,
          { type: 'BATCH', id: batch.id },
          { units, batches: 1 },
        );
      }
      return {
        replay: done.replay,
        movementId: done.movementId,
        ...this.moved(batch, done.quantityAfter),
      };
    });
  }

  // ------------------------------------------------------------------------------------------ supplier returns

  /** One return as the screen shows it (the same three lookups whether it is one or a whole page). */
  private async returnView(tx: TenantTx, tenantId: string, id: string) {
    const [view] = await this.returnViews(tx, tenantId, [id]);
    return view ?? notFound();
  }

  /** The returns with their lines, supplier and batches: three queries for any number of returns (no N+1). */
  private async returnViews(tx: TenantTx, tenantId: string, ids: string[]) {
    if (ids.length === 0) return [];
    const returns = await tx.pharmacySupplierReturn.findMany({
      where: { tenantId, id: { in: ids } },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    const suppliers = await tx.pharmacySupplier.findMany({
      where: { tenantId, id: { in: [...new Set(returns.map((r) => r.supplierId))] } },
      select: { id: true, code: true, name: true },
    });
    const batches = await tx.pharmacyStockBatch.findMany({
      where: {
        tenantId,
        id: { in: [...new Set(returns.flatMap((r) => r.lines.map((l) => l.batchId)))] },
      },
      select: {
        id: true,
        batchNumber: true,
        expiryDate: true,
        unitsPerPack: true,
        packsPerBox: true,
        medicine: { select: { code: true, name: true, unit: true, packUnit: true } },
      },
    });
    const supplierOf = new Map(suppliers.map((x) => [x.id, x]));
    const byId = new Map(batches.map((x) => [x.id, x]));
    const viewOf = new Map(
      returns.map((r) => [
        r.id,
        {
          id: r.id,
          branchId: r.branchId,
          supplier: supplierOf.get(r.supplierId) ?? { id: r.supplierId, code: null, name: null },
          creditNoteNo: r.creditNoteNo,
          note: r.note,
          createdAt: r.createdAt,
          unitsReturned: r.lines.reduce((n, l) => n + l.quantityUnits, 0),
          lines: r.lines.map((l) => {
            const b = byId.get(l.batchId);
            return {
              id: l.id,
              lineNo: l.lineNo,
              medicineId: l.medicineId,
              medicineCode: b?.medicine.code ?? null,
              medicineName: b?.medicine.name ?? null,
              unit: b?.medicine.unit ?? null,
              packUnit: b?.medicine.packUnit ?? null,
              packsPerBox: b?.packsPerBox ?? null,
              unitsPerPack: b?.unitsPerPack ?? 1,
              batchNumber: b?.batchNumber ?? null,
              expiryDate: b ? iso(b.expiryDate) : null,
              quantityUnits: l.quantityUnits,
              returned: b ? breakdownUnits(l.quantityUnits, b.unitsPerPack, b.packsPerBox) : null,
              reason: l.reason,
            };
          }),
        },
      ]),
    );
    // in the order asked for
    return ids.map((id) => viewOf.get(id)).filter((v) => v !== undefined);
  }

  async createReturn(actor: PharmacyActor, body: unknown, headerKey: string | null) {
    const input = parsed(() => parseSupplierReturn(body));
    const key = headerKey ?? input.idempotencyKey;
    if (!key) return invalid('idempotencyKey', 'KEY_REQUIRED');
    if (!keyOk(key)) return invalid('idempotencyKey', 'KEY_INVALID');
    const ids = input.lines.map((l) => l.batchId);
    const dupe = ids.findIndex((id, i) => ids.indexOf(id) !== i);
    if (dupe >= 0) return invalid(`lines.${dupe}.batchId`, 'DUPLICATE_BATCH');
    const hash = createHash('sha256')
      .update(JSON.stringify({ branch: actor.branchId, ...input, idempotencyKey: undefined }))
      .digest('hex');
    return this.tenantDb.withTenant(async (tx) => {
      const existing = await tx.pharmacySupplierReturn.findUnique({
        where: { tenantId_idempotencyKey: { tenantId: actor.tenantId, idempotencyKey: key } },
      });
      if (existing) {
        if (existing.requestHash !== hash)
          return conflictAt('IDEMPOTENCY_KEY_REUSED', 'idempotencyKey');
        return { replay: true, ...(await this.returnView(tx, actor.tenantId, existing.id)) };
      }
      const ctx = await this.ctxOf(tx, actor);
      const supplier = await tx.pharmacySupplier.findFirst({
        where: { id: input.supplierId, tenantId: actor.tenantId },
        select: { id: true },
      });
      if (!supplier) return invalid('supplierId', 'SUPPLIER_NOT_FOUND');
      const batches = await tx.pharmacyStockBatch.findMany({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, id: { in: ids } },
        select: { id: true, medicineId: true },
      });
      const batchOf = new Map(batches.map((b) => [b.id, b]));
      const planned = input.lines.map((line, i) => {
        const b = batchOf.get(line.batchId);
        if (!b) return invalid(`lines.${i}.batchId`, 'BATCH_NOT_FOUND');
        return { index: i, line, medicineId: b.medicineId };
      });
      const header = await tx.pharmacySupplierReturn.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          supplierId: supplier.id,
          creditNoteNo: input.creditNoteNo,
          note: input.note,
          createdBy: actor.userId,
          idempotencyKey: key,
          requestHash: hash,
        },
        select: { id: true },
      });
      const reference = { type: C.referenceReturn, id: header.id };
      // batches in a fixed order, so two returns never wait on each other in a circle
      let units = 0;
      for (const p of [...planned].sort((a, b) => a.line.batchId.localeCompare(b.line.batchId))) {
        await onLine(p.index, () =>
          this.engine.issueFromBatch(tx, ctx, {
            batchId: p.line.batchId,
            quantityUnits: p.line.quantityUnits,
            movementType: 'SUPPLIER_RETURN',
            reason: p.line.reason,
            reference,
            idempotencyKey: `${key}-${p.index + 1}`,
          }),
        );
        units += p.line.quantityUnits;
      }
      for (const p of planned) {
        await tx.pharmacySupplierReturnLine.create({
          data: {
            tenantId: actor.tenantId,
            returnId: header.id,
            lineNo: p.index + 1,
            medicineId: p.medicineId,
            batchId: p.line.batchId,
            quantityUnits: p.line.quantityUnits,
            reason: p.line.reason,
          },
        });
      }
      await this.audit(
        tx,
        actor,
        AUDIT.supplierReturn,
        header.id,
        'Pharmacy stock returned to a supplier',
        {
          kind: 'SUPPLIER_RETURN',
          batches: planned.length,
          units,
        },
      );
      await this.notice(tx, actor, KIND.supplierReturn, reference, {
        units,
        batches: planned.length,
      });
      return { replay: false, ...(await this.returnView(tx, actor.tenantId, header.id)) };
    }, LONG_JOB);
  }

  async listReturns(actor: PharmacyActor, page = 1) {
    const take = C.listPageSize;
    return this.tenantDb.withTenant(async (tx) => {
      const where = { tenantId: actor.tenantId, branchId: actor.branchId };
      const [total, rows] = await Promise.all([
        tx.pharmacySupplierReturn.count({ where }),
        tx.pharmacySupplierReturn.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (Math.max(page, 1) - 1) * take,
          take,
          select: { id: true },
        }),
      ]);
      const items = (
        await this.returnViews(
          tx,
          actor.tenantId,
          rows.map((r) => r.id),
        )
      ).map((v) => ({
        id: v.id,
        supplier: v.supplier,
        creditNoteNo: v.creditNoteNo,
        createdAt: v.createdAt,
        lineCount: v.lines.length,
        unitsReturned: v.unitsReturned,
      }));
      return { page: Math.max(page, 1), pageSize: take, total, items };
    });
  }

  async getReturn(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const own = await tx.pharmacySupplierReturn.findFirst({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
        select: { id: true },
      });
      if (!own) return notFound();
      return this.returnView(tx, actor.tenantId, id);
    });
  }

  // ------------------------------------------------------------------------------------------ stock audit

  private async auditView(tx: TenantTx, actor: PharmacyActor, id: string, withLines: boolean) {
    const a = await tx.pharmacyStockAudit.findFirstOrThrow({
      where: { id, tenantId: actor.tenantId },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    const counted = a.lines.filter((l) => l.countedUnits !== null);
    const head = {
      id: a.id,
      status: a.status as AuditStatus,
      note: a.note,
      createdAt: a.createdAt,
      approvedAt: a.approvedAt,
      cancelledAt: a.cancelledAt,
      lineCount: a.lines.length,
      countedCount: counted.length,
      differenceLines: counted.filter((l) => l.countedUnits !== l.countSystemQuantity).length,
      linesChanged: a.linesChanged,
      unitsPlus: a.unitsPlus,
      unitsMinus: a.unitsMinus,
    };
    if (!withLines) return head;
    const batches = await tx.pharmacyStockBatch.findMany({
      where: { tenantId: actor.tenantId, id: { in: a.lines.map((l) => l.batchId) } },
      select: {
        id: true,
        batchNumber: true,
        expiryDate: true,
        quantityOnHand: true,
        unitsPerPack: true,
        packsPerBox: true,
        medicine: { select: { code: true, name: true, unit: true, packUnit: true } },
      },
    });
    const byId = new Map(batches.map((b) => [b.id, b]));
    const movedCount = a.lines.filter((l) => {
      const b = byId.get(l.batchId);
      return (
        l.countedUnits !== null && b !== undefined && b.quantityOnHand !== l.countSystemQuantity
      );
    }).length;
    return {
      ...head,
      movedCount,
      lines: a.lines.map((l) => {
        const b = byId.get(l.batchId);
        return {
          id: l.id,
          lineNo: l.lineNo,
          medicineId: l.medicineId,
          medicineCode: b?.medicine.code ?? null,
          medicineName: b?.medicine.name ?? null,
          unit: b?.medicine.unit ?? null,
          packUnit: b?.medicine.packUnit ?? null,
          packsPerBox: b?.packsPerBox ?? null,
          unitsPerPack: b?.unitsPerPack ?? 1,
          batchNumber: b?.batchNumber ?? null,
          expiryDate: b ? iso(b.expiryDate) : null,
          systemUnits: l.systemUnits,
          countedUnits: l.countedUnits,
          countSystemQuantity: l.countSystemQuantity,
          // counted minus what the system held when the count was typed
          difference:
            l.countedUnits === null || l.countSystemQuantity === null
              ? null
              : l.countedUnits - l.countSystemQuantity,
          // the batch moved after this count was typed (a sale, a receipt ...): the line must be counted again
          movedSince:
            l.countedUnits !== null && b ? b.quantityOnHand !== l.countSystemQuantity : false,
        };
      }),
    };
  }

  async startAudit(actor: PharmacyActor, body: unknown) {
    const input = parsed(() => parseAuditStart(body));
    return this.tenantDb.withTenant(async (tx) => {
      const open = await tx.pharmacyStockAudit.findFirst({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, status: 'OPEN' },
        select: { id: true },
      });
      if (open) return conflictAt('AUDIT_ALREADY_OPEN', undefined, { auditId: open.id });
      let medicineIds = input.medicineIds;
      if (input.q || input.category || input.letterFrom) {
        // a selection: medicines by name or code, by form (category) and/or by the first letter of the name
        const letters = input.letterFrom
          ? lettersBetween(input.letterFrom, input.letterTo ?? input.letterFrom)
          : null;
        const and: Prisma.MedicineWhereInput[] = [];
        if (input.q) {
          and.push({
            OR: [
              { name: { contains: input.q, mode: 'insensitive' } },
              { code: { contains: input.q, mode: 'insensitive' } },
            ],
          });
        }
        if (input.category) and.push({ form: { equals: input.category, mode: 'insensitive' } });
        if (letters) {
          and.push({ OR: letters.map((l) => ({ name: { startsWith: l, mode: 'insensitive' } })) });
        }
        const found = await tx.medicine.findMany({
          where: {
            tenantId: actor.tenantId,
            ...(medicineIds ? { id: { in: medicineIds } } : {}),
            AND: and,
          },
          select: { id: true },
          take: C.maxSelectionMedicines,
        });
        medicineIds = found.map((m) => m.id);
        if (medicineIds.length === 0) return conflictAt('NOTHING_TO_COUNT');
      }
      const batches = await tx.pharmacyStockBatch.findMany({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          // batches with stock AND batches below 0 (a sale went out before its goods were entered): a negative batch is
          // counted too, against its negative figure
          quantityOnHand: { not: 0 },
          ...(medicineIds ? { medicineId: { in: medicineIds } } : {}),
        },
        orderBy: [{ medicineId: 'asc' }, { expiryDate: 'asc' }, { id: 'asc' }],
        select: { id: true, medicineId: true, quantityOnHand: true },
        take: C.maxAuditBatches + 1,
      });
      if (batches.length === 0) return conflictAt('NOTHING_TO_COUNT');
      if (batches.length > C.maxAuditBatches) return conflictAt('TOO_MANY_BATCHES');
      let created: { id: string };
      try {
        created = await tx.pharmacyStockAudit.create({
          data: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            note: input.note,
            createdBy: actor.userId,
          },
          select: { id: true },
        });
      } catch (error) {
        // two people started an audit at the same moment: the unique index lets one win
        if ((error as { code?: string } | null)?.code === 'P2002')
          return conflictAt('AUDIT_ALREADY_OPEN');
        throw error;
      }
      await tx.pharmacyStockAuditLine.createMany({
        data: batches.map((b, i) => ({
          tenantId: actor.tenantId,
          auditId: created.id,
          lineNo: i + 1,
          medicineId: b.medicineId,
          batchId: b.id,
          systemUnits: b.quantityOnHand,
        })),
      });
      await this.audit(tx, actor, AUDIT.auditCreate, created.id, 'Pharmacy stock audit started', {
        kind: 'START',
        batches: batches.length,
      });
      return this.auditView(tx, actor, created.id, true);
    }, LONG_JOB);
  }

  /** The audits of this branch as summaries: counts only, no lines (the lines load when one audit is opened). */
  async listAudits(actor: PharmacyActor, page = 1) {
    const take = C.listPageSize;
    return this.tenantDb.withTenant(async (tx) => {
      const where = { tenantId: actor.tenantId, branchId: actor.branchId };
      const [total, rows] = await Promise.all([
        tx.pharmacyStockAudit.count({ where }),
        tx.pharmacyStockAudit.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (Math.max(page, 1) - 1) * take,
          take,
        }),
      ]);
      const sums =
        rows.length === 0
          ? []
          : await tx.$queryRaw<
              Array<{ audit_id: string; lines: number; counted: number; differences: number }>
            >`SELECT audit_id, count(*)::int AS lines, count(counted_units)::int AS counted,
                     (count(*) FILTER (WHERE counted_units IS NOT NULL AND counted_units <> count_system_quantity))::int
                       AS differences
                FROM pharmacy_stock_audit_lines
               WHERE tenant_id = ${actor.tenantId} AND audit_id IN (${Prisma.join(rows.map((r) => r.id))})
               GROUP BY audit_id`;
      const sumOf = new Map(sums.map((x) => [x.audit_id, x]));
      const items = rows.map((a) => ({
        id: a.id,
        status: a.status as AuditStatus,
        note: a.note,
        createdAt: a.createdAt,
        approvedAt: a.approvedAt,
        cancelledAt: a.cancelledAt,
        lineCount: sumOf.get(a.id)?.lines ?? 0,
        countedCount: sumOf.get(a.id)?.counted ?? 0,
        differenceLines: sumOf.get(a.id)?.differences ?? 0,
        linesChanged: a.linesChanged,
        unitsPlus: a.unitsPlus,
        unitsMinus: a.unitsMinus,
      }));
      return { page: Math.max(page, 1), pageSize: take, total, items };
    });
  }

  private async ownAudit(tx: TenantTx, actor: PharmacyActor, id: string) {
    const a = await tx.pharmacyStockAudit.findFirst({
      where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
      select: { id: true, status: true },
    });
    return a ?? notFound();
  }

  async getAudit(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      await this.ownAudit(tx, actor, id);
      return this.auditView(tx, actor, id, true);
    });
  }

  /** Writes the counted quantities (the counts of a line can be changed while the audit is open). */
  async saveCounts(actor: PharmacyActor, id: string, body: unknown) {
    const input = parsed(() => parseCounts(body));
    return this.tenantDb.withTenant(async (tx) => {
      const audit = await this.ownAudit(tx, actor, id);
      if (audit.status !== 'OPEN') return conflictAt('AUDIT_NOT_OPEN');
      const lines = await tx.pharmacyStockAuditLine.findMany({
        where: {
          tenantId: actor.tenantId,
          auditId: id,
          id: { in: input.lines.map((l) => l.lineId) },
        },
        select: { id: true, batchId: true },
      });
      const known = new Set(lines.map((l) => l.id));
      // what the system holds for each of these batches right now: stored with the count it belongs to
      const batchOfLine = new Map(lines.map((l) => [l.id, l.batchId]));
      const held = new Map(
        (
          await tx.pharmacyStockBatch.findMany({
            where: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              id: { in: lines.map((l) => l.batchId) },
            },
            select: { id: true, quantityOnHand: true },
          })
        ).map((b) => [b.id, b.quantityOnHand]),
      );
      const missing = input.lines.findIndex((l) => !known.has(l.lineId));
      if (missing >= 0) return invalid(`lines.${missing}.lineId`, 'LINE_NOT_FOUND');
      const now = this.clock.now();
      for (const l of input.lines) {
        try {
          await tx.pharmacyStockAuditLine.update({
            where: { tenantId_id: { tenantId: actor.tenantId, id: l.lineId } },
            data: {
              countedUnits: l.countedUnits,
              countSystemQuantity: held.get(batchOfLine.get(l.lineId)!) ?? 0,
              countedBy: actor.userId,
              countedAt: now,
            },
          });
        } catch (error) {
          // an approval that ran at the same moment finished the audit first
          if (/lines change only while the audit is open/.test(String((error as Error).message))) {
            return conflictAt('AUDIT_NOT_OPEN');
          }
          throw error;
        }
      }
      return this.auditView(tx, actor, id, true);
    });
  }

  /**
   * Approves the audit. Every counted line is posted as an ADJUSTMENT of counted minus the quantity the system held
   * WHEN THAT COUNT WAS TYPED (stored on the line), so a sale or receipt made before the count is typed is never taken
   * off twice. A line whose batch has moved since its count was typed is refused until it is counted again: nothing is
   * posted at all (409 STOCK_MOVED_SINCE_COUNT, field lines.N.countedUnits). The batch quantity is checked again under
   * the batch lock when the adjustment is made, so a sale at the same moment cannot slip in. A second approval answers
   * with the finished audit.
   */
  async approveAudit(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const own = await this.ownAudit(tx, actor, id);
      if (own.status === 'APPROVED') return this.auditView(tx, actor, id, true);
      if (own.status !== 'OPEN') return conflictAt('AUDIT_NOT_OPEN');
      // claim the audit: the row is locked by this update, so two approvals cannot both run
      const claimed = await tx.pharmacyStockAudit.updateMany({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId, status: 'OPEN' },
        data: {
          status: 'APPROVED',
          approvedBy: actor.userId,
          approvedAt: this.clock.now(),
        },
      });
      if (claimed.count === 0) {
        const now = await this.ownAudit(tx, actor, id);
        return now.status === 'APPROVED'
          ? this.auditView(tx, actor, id, true)
          : conflictAt('AUDIT_NOT_OPEN');
      }
      const ctx = await this.ctxOf(tx, actor);
      const lines = await tx.pharmacyStockAuditLine.findMany({
        where: { tenantId: actor.tenantId, auditId: id },
        orderBy: { lineNo: 'asc' },
      });
      const counted = lines.filter(
        (l) => l.countedUnits !== null && l.countSystemQuantity !== null,
      );
      if (counted.length === 0) return conflictAt('NOTHING_COUNTED');
      const held = new Map(
        (
          await tx.pharmacyStockBatch.findMany({
            where: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              id: { in: counted.map((l) => l.batchId) },
            },
            select: { id: true, quantityOnHand: true },
          })
        ).map((b) => [b.id, b.quantityOnHand]),
      );
      // refuse the whole approval while any counted line has moved since it was counted
      const movedAt = lines.findIndex(
        (l) => l.countedUnits !== null && (held.get(l.batchId) ?? -1) !== l.countSystemQuantity,
      );
      if (movedAt >= 0) {
        return conflictAt('STOCK_MOVED_SINCE_COUNT', `lines.${movedAt}.countedUnits`);
      }
      const reference = { type: C.referenceAudit, id };
      let changed = 0;
      let plus = 0;
      let minus = 0;
      // batches in a fixed order, so two approvals or an approval and a sale never wait on each other in a circle
      for (const [index, l] of [...lines.entries()].sort((a, b) =>
        a[1].batchId.localeCompare(b[1].batchId),
      )) {
        if (l.countedUnits === null || l.countSystemQuantity === null) continue;
        const diff = l.countedUnits - l.countSystemQuantity;
        if (diff === 0) continue;
        try {
          await this.engine.adjust(tx, ctx, {
            batchId: l.batchId,
            delta: diff,
            reason: C.auditReason,
            reference,
            idempotencyKey: `audit-${id}-${l.id}`,
            expectedQuantity: l.countSystemQuantity,
          });
        } catch (error) {
          if (error instanceof StockEngineError && error.code === 'BATCH_MOVED') {
            // a sale or receipt made it between the check above and the batch lock: nothing is posted
            return conflictAt('STOCK_MOVED_SINCE_COUNT', `lines.${index}.countedUnits`);
          }
          if (error instanceof StockEngineError) {
            return asHttp(() =>
              Promise.reject(
                new StockEngineError(
                  error.code,
                  `lines.${index}.${error.field ?? 'line'}`,
                  error.details,
                ),
              ),
            );
          }
          throw error;
        }
        changed += 1;
        if (diff > 0) plus += diff;
        else minus += -diff;
      }
      await tx.pharmacyStockAudit.updateMany({
        where: { id, tenantId: actor.tenantId, status: 'APPROVED' },
        data: { linesChanged: changed, unitsPlus: plus, unitsMinus: minus },
      });
      await this.audit(tx, actor, AUDIT.auditApprove, id, 'Pharmacy stock audit approved', {
        kind: 'APPROVE',
        linesChanged: changed,
        unitsPlus: plus,
        unitsMinus: minus,
      });
      await this.notice(tx, actor, KIND.audit, reference, {
        lines: changed,
        plus,
        minus,
        units: plus + minus,
      });
      return this.auditView(tx, actor, id, true);
    }, LONG_JOB);
  }

  async cancelAudit(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const own = await this.ownAudit(tx, actor, id);
      if (own.status === 'CANCELLED') return this.auditView(tx, actor, id, true);
      if (own.status !== 'OPEN') return conflictAt('AUDIT_NOT_OPEN');
      const claimed = await tx.pharmacyStockAudit.updateMany({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId, status: 'OPEN' },
        data: { status: 'CANCELLED', cancelledBy: actor.userId, cancelledAt: this.clock.now() },
      });
      if (claimed.count === 0) return conflictAt('AUDIT_NOT_OPEN');
      await this.audit(tx, actor, AUDIT.auditCancel, id, 'Pharmacy stock audit cancelled', {
        kind: 'CANCEL',
      });
      return this.auditView(tx, actor, id, true);
    });
  }
}
