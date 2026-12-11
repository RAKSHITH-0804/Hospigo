import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { PharmacyNoticesService } from '../pharmacy-notices/pharmacy-notices.service';
import { breakdownUnits } from '../pharmacy-stock/engine/stock-display';
import { StockEngine, type StockCtx } from '../pharmacy-stock/engine/stock-engine.service';
import { StockEngineError } from '../pharmacy-stock/engine/stock-errors';
import { lockMedicineBranch } from '../pharmacy-stock/engine/stock-locks';
import { entryFactor } from '../pharmacy-stock/engine/stock-money';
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
  PHARMACY_MODULE_CODE,
  PHARMACY_JOB_TIMEOUT_MS,
} from '../pharmacy-stock/pharmacy-stock.config';
import {
  PHARMACY_TRANSFERS_CONFIG as C,
  PHARMACY_TRANSFER_AUDIT as AUDIT,
  TRANSFER_NOTICE_KIND,
  type TransferBox,
  type TransferStatus,
} from './pharmacy-transfers.config';
import { parseReceive, parseTransfer } from './pharmacy-transfers.rules';

const LONG_JOB = { timeoutMs: PHARMACY_JOB_TIMEOUT_MS.standard } as const;
const conflictAt = (reason: string, field?: string, extra?: Record<string, unknown>): never => {
  throw pharmacyError(409, PharmacyErrorCode.CONFLICT, {
    reason,
    ...(field ? { field } : {}),
    ...(extra ?? {}),
  });
};

/** Re-throws an engine refusal with the line it belongs to (lines.2.quantityUnits), as an API error. */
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
 * Stock transfer between branches (P1c(a)). The sender is charged at once (TRANSFER_OUT, earliest expiry first, by the
 * stock engine) and the transfer is IN_TRANSIT until the receiving branch confirms what arrived (TRANSFER_IN). A
 * shortfall is flagged to BOTH branches. A transfer is never cancelled, edited or deleted: a mistake is a reverse
 * transfer. Hospital, branch and user come from the verified token only.
 */
@Injectable()
export class PharmacyTransfersService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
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

  // ------------------------------------------------------------------------------------------ destinations

  /** The other branches of this hospital that run the Pharmacy: where a transfer can go. */
  async destinations(actor: PharmacyActor) {
    const branches = await this.tenantDb.withTenant((tx) =>
      tx.branch.findMany({
        where: { tenantId: actor.tenantId, isActive: true, id: { not: actor.branchId } },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    );
    const out: Array<{ id: string; name: string }> = [];
    for (const b of branches) {
      if (await this.access.moduleEnabled(b.id, PHARMACY_MODULE_CODE)) out.push(b);
    }
    return { items: out };
  }

  // ------------------------------------------------------------------------------------------ views

  private async viewOf(tx: TenantTx, tenantId: string, id: string, withLines: boolean) {
    const t = await tx.pharmacyTransfer.findFirstOrThrow({
      where: { id, tenantId },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    const branches = await tx.branch.findMany({
      where: { tenantId, id: { in: [t.fromBranchId, t.toBranchId] } },
      select: { id: true, name: true },
    });
    const branchName = new Map(branches.map((b) => [b.id, b.name]));
    const received = t.status !== 'IN_TRANSIT';
    const unitsSent = t.lines.reduce((n, l) => n + l.quantitySent, 0);
    const unitsReceived = received
      ? t.lines.reduce((n, l) => n + (l.quantityReceived ?? 0), 0)
      : null;
    const head = {
      id: t.id,
      status: t.status as TransferStatus,
      fromBranch: { id: t.fromBranchId, name: branchName.get(t.fromBranchId) ?? null },
      toBranch: { id: t.toBranchId, name: branchName.get(t.toBranchId) ?? null },
      note: t.note,
      sentAt: t.sentAt,
      receivedAt: t.receivedAt,
      lineCount: t.lines.length,
      unitsSent,
      unitsReceived,
      difference: t.status === 'RECEIVED_WITH_DIFFERENCE',
    };
    if (!withLines) return head;
    const medicines = await tx.medicine.findMany({
      where: { tenantId, id: { in: [...new Set(t.lines.map((l) => l.medicineId))] } },
      select: { id: true, code: true, name: true, unit: true, packUnit: true, packsPerBox: true },
    });
    const byId = new Map(medicines.map((m) => [m.id, m]));
    return {
      ...head,
      lines: t.lines.map((l) => {
        const m = byId.get(l.medicineId);
        return {
          id: l.id,
          lineNo: l.lineNo,
          medicineId: l.medicineId,
          medicineCode: m?.code ?? null,
          medicineName: m?.name ?? null,
          unit: m?.unit ?? null,
          packUnit: m?.packUnit ?? null,
          packsPerBox: m?.packsPerBox ?? null,
          unitsPerPack: l.unitsPerPack,
          batchNumber: l.batchNumber,
          expiryDate: iso(l.expiryDate),
          quantitySent: l.quantitySent,
          sent: breakdownUnits(l.quantitySent, l.unitsPerPack, m?.packsPerBox ?? null),
          quantityReceived: l.quantityReceived,
          received:
            l.quantityReceived === null
              ? null
              : breakdownUnits(l.quantityReceived, l.unitsPerPack, m?.packsPerBox ?? null),
          shortBy: l.quantityReceived === null ? null : l.quantitySent - l.quantityReceived,
        };
      }),
    };
  }

  async list(actor: PharmacyActor, query: { box?: string; status?: string; page?: number }) {
    const box = (query.box ?? 'all') as TransferBox;
    if (!C.boxes.includes(box)) return invalid('box', 'BOX_INVALID');
    if (
      query.status !== undefined &&
      !['IN_TRANSIT', 'RECEIVED', 'RECEIVED_WITH_DIFFERENCE'].includes(query.status)
    ) {
      return invalid('status', 'STATUS_INVALID');
    }
    const page = Math.max(query.page ?? 1, 1);
    return this.tenantDb.withTenant(async (tx) => {
      const mine =
        box === 'out'
          ? { fromBranchId: actor.branchId }
          : box === 'in'
            ? { toBranchId: actor.branchId }
            : { OR: [{ fromBranchId: actor.branchId }, { toBranchId: actor.branchId }] };
      const where = {
        tenantId: actor.tenantId,
        ...mine,
        ...(query.status ? { status: query.status } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.pharmacyTransfer.count({ where }),
        tx.pharmacyTransfer.findMany({
          where,
          orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * C.listPageSize,
          take: C.listPageSize,
          select: { id: true },
        }),
      ]);
      const items = [];
      for (const r of rows) items.push(await this.viewOf(tx, actor.tenantId, r.id, false));
      return { page, pageSize: C.listPageSize, total, items };
    });
  }

  /** One transfer, to the branch that sent it and the branch it is going to; to nobody else. */
  async get(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const own = await tx.pharmacyTransfer.findFirst({
        where: {
          id,
          tenantId: actor.tenantId,
          OR: [{ fromBranchId: actor.branchId }, { toBranchId: actor.branchId }],
        },
        select: { id: true },
      });
      if (!own) return notFound();
      return this.viewOf(tx, actor.tenantId, id, true);
    });
  }

  // ------------------------------------------------------------------------------------------ send

  async send(actor: PharmacyActor, body: unknown, headerKey: string | null) {
    const input = parsed(() => parseTransfer(body));
    const key = headerKey ?? input.idempotencyKey;
    if (!key) return invalid('idempotencyKey', 'KEY_REQUIRED');
    if (key.length < 8 || key.length > 70 || /\s|#/.test(key))
      return invalid('idempotencyKey', 'KEY_INVALID');
    if (input.toBranchId === actor.branchId) return invalid('toBranchId', 'SAME_BRANCH');
    const hash = createHash('sha256')
      .update(
        JSON.stringify({
          from: actor.branchId,
          to: input.toBranchId,
          note: input.note,
          lines: input.lines,
        }),
      )
      .digest('hex');

    return this.tenantDb.withTenant(async (tx) => {
      const existing = await tx.pharmacyTransfer.findUnique({
        where: { tenantId_idempotencyKey: { tenantId: actor.tenantId, idempotencyKey: key } },
      });
      if (existing) {
        if (existing.requestHash !== hash)
          return conflictAt('IDEMPOTENCY_KEY_REUSED', 'idempotencyKey');
        return { replay: true, ...(await this.viewOf(tx, actor.tenantId, existing.id, true)) };
      }
      const ctx = await this.ctxOf(tx, actor);

      const destination = await tx.branch.findFirst({
        where: { id: input.toBranchId, tenantId: actor.tenantId, isActive: true },
        select: { id: true },
      });
      if (!destination) return invalid('toBranchId', 'BRANCH_NOT_FOUND');
      if (!(await this.access.moduleEnabled(destination.id, PHARMACY_MODULE_CODE))) {
        return conflictAt('PHARMACY_OFF_AT_DESTINATION', 'toBranchId');
      }

      const ids = input.lines.map((l) => l.medicineId);
      const dupe = ids.findIndex((id, i) => ids.indexOf(id) !== i);
      if (dupe >= 0) return invalid(`lines.${dupe}.medicineId`, 'DUPLICATE_MEDICINE');
      const medicines = await tx.medicine.findMany({
        where: { tenantId: actor.tenantId, id: { in: ids } },
        select: { id: true, active: true, unitsPerPack: true, packsPerBox: true },
      });
      const medicineOf = new Map(medicines.map((m) => [m.id, m]));
      const off = new Set(
        (
          await tx.pharmacyBranchMedicine.findMany({
            where: {
              tenantId: actor.tenantId,
              branchId: destination.id,
              medicineId: { in: ids },
              enabled: false,
            },
            select: { medicineId: true },
          })
        ).map((r) => r.medicineId),
      );
      // A medicine with a batch below 0 here (a sale went out before its goods were entered) is not sent: its shelf count
      // cannot be trusted until a receipt clears the negative. One medicine at a time in id order, under the same lock a
      // sale and a receipt take, so the check and the issue below see the same stock.
      for (const id of [...ids].sort()) {
        await lockMedicineBranch(tx, actor.tenantId, actor.branchId, id);
      }
      const negative = new Set(
        (
          await tx.pharmacyStockBatch.findMany({
            where: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              medicineId: { in: ids },
              quantityOnHand: { lt: 0 },
            },
            select: { medicineId: true },
          })
        ).map((b) => b.medicineId),
      );
      const planned = input.lines.map((line, i) => {
        if (negative.has(line.medicineId))
          return conflictAt('NEGATIVE_STOCK', `lines.${i}.medicineId`);
        const m = medicineOf.get(line.medicineId);
        if (!m) return invalid(`lines.${i}.medicineId`, 'MEDICINE_NOT_FOUND');
        if (!m.active) return conflictAt('MEDICINE_INACTIVE', `lines.${i}.medicineId`);
        if (off.has(m.id))
          return conflictAt('MEDICINE_OFF_AT_DESTINATION', `lines.${i}.medicineId`);
        let factor: number;
        try {
          factor = entryFactor(line.enteredUnit, m);
        } catch (error) {
          if (error instanceof StockEngineError) {
            return invalid(`lines.${i}.enteredUnit`, error.code);
          }
          throw error;
        }
        return { index: i, medicineId: m.id, quantityUnits: line.enteredQuantity * factor };
      });

      const header = await tx.pharmacyTransfer.create({
        data: {
          tenantId: actor.tenantId,
          fromBranchId: actor.branchId,
          toBranchId: destination.id,
          note: input.note,
          sentBy: actor.userId,
          idempotencyKey: key,
          requestHash: hash,
        },
        select: { id: true },
      });
      const reference = { type: C.referenceType, id: header.id };
      let lineNo = 0;
      // one medicine at a time in a fixed order, so two transfers never wait on each other in a circle
      for (const p of [...planned].sort((a, b) => a.medicineId.localeCompare(b.medicineId))) {
        const issued = await onLine(p.index, () =>
          this.engine.issue(tx, ctx, {
            medicineId: p.medicineId,
            quantityUnits: p.quantityUnits,
            movementType: 'TRANSFER_OUT',
            reference,
            idempotencyKey: `${key}-${p.index + 1}`,
          }),
        );
        const unitsPerPack = medicineOf.get(p.medicineId)!.unitsPerPack;
        for (const a of issued.allocations) {
          lineNo += 1;
          await tx.pharmacyTransferLine.create({
            data: {
              tenantId: actor.tenantId,
              transferId: header.id,
              lineNo,
              medicineId: p.medicineId,
              sourceBatchId: a.batchId,
              batchNumber: a.batchNumber,
              expiryDate: new Date(`${a.expiryDate}T00:00:00.000Z`),
              unitsPerPack,
              costPerPackPaise: a.costPerPackPaise,
              mrpPerPackPaise: a.mrpPerPackPaise,
              quantitySent: a.quantityUnits,
            },
          });
        }
      }
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: AUDIT.send.action,
          entityType: AUDIT.send.entityType,
          entityId: header.id,
          reason: 'Pharmacy stock transfer sent',
          metadata: { kind: 'SEND', medicines: planned.length, batches: lineNo },
        },
      });
      return { replay: false, ...(await this.viewOf(tx, actor.tenantId, header.id, true)) };
    }, LONG_JOB);
  }

  // ------------------------------------------------------------------------------------------ receive

  async receive(actor: PharmacyActor, id: string, body: unknown) {
    const input = parsed(() => parseReceive(body));
    return this.tenantDb.withTenant(async (tx) => {
      // only the receiving branch can confirm; the sender gets "not found". The row is locked for the whole confirmation.
      const locked = await tx.$queryRaw<
        Array<{ status: string }>
      >`SELECT status FROM pharmacy_transfers
         WHERE tenant_id = ${actor.tenantId} AND id = ${id} AND to_branch_id = ${actor.branchId} FOR UPDATE`;
      if (locked.length === 0) return notFound();
      const lines = await tx.pharmacyTransferLine.findMany({
        where: { tenantId: actor.tenantId, transferId: id },
        orderBy: { lineNo: 'asc' },
      });
      const wanted = new Map(input.lines.map((l) => [l.lineId, l.quantityReceived]));
      if (
        wanted.size !== input.lines.length ||
        wanted.size !== lines.length ||
        lines.some((l) => !wanted.has(l.id))
      ) {
        return invalid('lines', 'LINES_MISMATCH');
      }

      if (locked[0]!.status !== 'IN_TRANSIT') {
        // a second confirmation (a double click, or two at the same moment): the same answer is fine, another is not
        const same = lines.every((l) => l.quantityReceived === wanted.get(l.id));
        if (!same) return conflictAt('ALREADY_RECEIVED');
        return { replay: true, ...(await this.viewOf(tx, actor.tenantId, id, true)) };
      }
      for (const [i, l] of lines.entries()) {
        if (wanted.get(l.id)! > l.quantitySent) {
          return invalid(`lines.${i}.quantityReceived`, 'RECEIVED_MORE_THAN_SENT');
        }
      }

      const ctx = await this.ctxOf(tx, actor);
      const reference = { type: C.referenceType, id };
      // in a fixed order again (medicine, then batch), so two confirmations never wait on each other in a circle
      const order = [...lines.entries()].sort(
        (a, b) =>
          a[1].medicineId.localeCompare(b[1].medicineId) ||
          a[1].batchNumber.localeCompare(b[1].batchNumber),
      );
      let short = 0;
      let shortLines = 0;
      for (const [index, l] of order) {
        const got = wanted.get(l.id)!;
        if (got < l.quantitySent) {
          short += l.quantitySent - got;
          shortLines += 1;
        }
        if (got > 0) {
          await onLine(index, () =>
            this.engine.receive(tx, ctx, {
              medicineId: l.medicineId,
              batchNumber: l.batchNumber,
              expiryDate: iso(l.expiryDate),
              quantityUnits: got,
              costPerPackPaise: l.costPerPackPaise,
              mrpPerPackPaise: l.mrpPerPackPaise,
              movementType: 'TRANSFER_IN',
              reference,
              idempotencyKey: `recv-${id}-${l.lineNo}`,
            }),
          );
        }
        await tx.pharmacyTransferLine.update({
          where: { tenantId_id: { tenantId: actor.tenantId, id: l.id } },
          data: { quantityReceived: got },
        });
      }
      const difference = shortLines > 0;
      const t = await tx.pharmacyTransfer.update({
        where: { tenantId_id: { tenantId: actor.tenantId, id } },
        data: {
          status: difference ? 'RECEIVED_WITH_DIFFERENCE' : 'RECEIVED',
          receivedBy: actor.userId,
          receivedAt: this.clock.now(),
        },
      });
      if (difference) {
        // flagged to BOTH branches
        for (const branchId of [t.fromBranchId, t.toBranchId]) {
          await this.notices.create(tx, {
            tenantId: actor.tenantId,
            branchId,
            kind: TRANSFER_NOTICE_KIND,
            reference,
            details: { linesShort: shortLines, unitsShort: short },
          });
        }
      }
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: AUDIT.receive.action,
          entityType: AUDIT.receive.entityType,
          entityId: id,
          reason: 'Pharmacy stock transfer received',
          metadata: { kind: 'RECEIVE', difference, linesShort: shortLines },
        },
      });
      return { replay: false, ...(await this.viewOf(tx, actor.tenantId, id, true)) };
    }, LONG_JOB);
  }
}
