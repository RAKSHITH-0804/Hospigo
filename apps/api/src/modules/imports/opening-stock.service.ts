import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { Prisma } from '../../generated/prisma';
import { computeReceiptLine } from '../pharmacy-stock/engine/stock-money';
import { StockEngine, type StockCtx } from '../pharmacy-stock/engine/stock-engine.service';
import { StockEngineError } from '../pharmacy-stock/engine/stock-errors';
import {
  financialYearOf,
  hospitalToday,
  hospitalZone,
  isoDate as iso,
} from '../pharmacy-stock/engine/stock-time';
import { conflict, invalid, notFound } from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { asHttp } from '../pharmacy-stock/pharmacy-stock-api.errors';
import { IMPORT_LIMITS } from './import.config';
import {
  OPENING_ROW_MESSAGES,
  OPENING_STOCK_AUDIT as AUDIT,
  OPENING_STOCK_COLUMNS,
  OPENING_STOCK_CONFIG as C,
  type OpeningColumnKey,
} from './opening-stock.config';
import { parseOpeningRow, rawText } from './opening-stock.rules';
import { readOpeningSheet } from './opening-stock.sheet';
import { ImportFileError, inspectXlsx } from './xlsx-file';
import { PHARMACY_JOB_TIMEOUT_MS } from '../pharmacy-stock/pharmacy-stock.config';

const LONG_JOB = { timeoutMs: PHARMACY_JOB_TIMEOUT_MS.import } as const;

type ImportRow = Prisma.PharmacyOpeningImportGetPayload<object>;

@Injectable()
export class OpeningStockService {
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

  private view(row: ImportRow) {
    return {
      id: row.id,
      branchId: row.branchId,
      status: row.status as 'PREVIEW' | 'POSTED' | 'UNDONE',
      period: row.period,
      fileName: row.fileName,
      totalRows: row.totalRows,
      errorRows: row.errorRows,
      okRows: row.totalRows - row.errorRows,
      totalPaise: Number(row.totalPaise),
      createdAt: row.createdAt,
      createdBy: row.createdBy,
      postedAt: row.postedAt,
      undoneAt: row.undoneAt,
    };
  }

  /** The import of THIS branch (another branch's import is "not found"), locked for the rest of the transaction. */
  private async lockImport(tx: TenantTx, actor: PharmacyActor, id: string): Promise<ImportRow> {
    const found = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM pharmacy_opening_imports
       WHERE tenant_id = ${actor.tenantId} AND branch_id = ${actor.branchId} AND id = ${id} FOR UPDATE`;
    if (found.length === 0) return notFound();
    return tx.pharmacyOpeningImport.findFirstOrThrow({
      where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
    });
  }

  // ------------------------------------------------------------------------------------------ template

  async template(): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Opening stock');
    sheet.columns = OPENING_STOCK_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: 26 }));
    sheet.getRow(1).font = { bold: true };
    const help = workbook.addWorksheet('Help');
    help.getColumn(1).width = 110;
    for (const line of [
      'One row per medicine and batch. Medicine code must exist in the medicine list.',
      'Expiry date: YYYY-MM-DD, DD/MM/YYYY or MM/YYYY (month only means the last day of the month).',
      'Quantity is in the Unit you choose: BOX, PACK or UNIT (empty means PACK).',
      'Cost price per unit is the price of one BOX, PACK or UNIT in rupees. MRP is the printed price of one PACK in rupees.',
      'Expired batches are refused: remove them from the sheet and dispose of them.',
      'A file can be posted once per branch and financial year; the whole import can be undone while no stock has moved.',
    ]) {
      help.addRow([line]);
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  // ------------------------------------------------------------------------------------------ upload and preview

  async upload(actor: PharmacyActor, file: { buffer?: Buffer; originalname?: string } | undefined) {
    const buffer = file?.buffer;
    if (!buffer || buffer.length === 0) return invalid('file', 'NO_FILE');
    let sheetRows;
    try {
      if (buffer.length > IMPORT_LIMITS.maxBytes) throw new ImportFileError('TOO_BIG');
      inspectXlsx(buffer);
      sheetRows = await readOpeningSheet(buffer);
    } catch (error) {
      if (error instanceof ImportFileError) {
        return invalid('file', error.reason);
      }
      throw error;
    }
    const fileName =
      (file?.originalname ?? 'opening-stock.xlsx')
        .replace(/[\r\n]/g, ' ')
        .slice(0, C.fileNameMax) || 'opening-stock.xlsx';
    const sha256 = createHash('sha256').update(buffer).digest('hex');

    return this.tenantDb.withTenant(async (tx) => {
      const ctx = await this.ctxOf(tx, actor);
      const medicines = await tx.medicine.findMany({
        where: { tenantId: actor.tenantId },
        select: { id: true, code: true, active: true, unitsPerPack: true, packsPerBox: true },
      });
      const byCode = new Map(medicines.map((m) => [m.code.toLowerCase(), m]));
      const off = new Set(
        (
          await tx.pharmacyBranchMedicine.findMany({
            where: { tenantId: actor.tenantId, branchId: actor.branchId, enabled: false },
            select: { medicineId: true },
          })
        ).map((r) => r.medicineId),
      );
      const wanted = [
        ...new Set(
          sheetRows
            .map(
              (r) =>
                byCode.get(
                  String(r.cells.code ?? '')
                    .trim()
                    .toLowerCase(),
                )?.id,
            )
            .filter((v): v is string => Boolean(v)),
        ),
      ];
      const batches = await tx.pharmacyStockBatch.findMany({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, medicineId: { in: wanted } },
        select: {
          medicineId: true,
          batchNumber: true,
          expiryDate: true,
          mrpPerPackPaise: true,
          unitsPerPack: true,
          packsPerBox: true,
        },
      });
      const existing = new Map(batches.map((b) => [`${b.medicineId}|${b.batchNumber}`, b]));

      const seen = new Set<string>();
      let totalPaise = 0n;
      const out: Prisma.PharmacyOpeningImportRowCreateManyInput[] = [];
      for (const r of sheetRows) {
        const raw = Object.fromEntries(
          OPENING_STOCK_COLUMNS.map((c) => [c.key, rawText(r.cells[c.key as OpeningColumnKey])]),
        );
        const base = { tenantId: actor.tenantId, importId: '', rowNumber: r.rowNumber, raw };
        const parsedRow = parseOpeningRow(r.cells, ctx.today);
        const code = rawText(r.cells.code).trim().slice(0, C.codeMax) || null;
        if (!parsedRow.ok) {
          out.push({
            ...base,
            medicineCode: code,
            errorCode: parsedRow.code,
            errorField: parsedRow.field,
          });
          continue;
        }
        const fail = (errorCode: string, errorField: OpeningColumnKey) =>
          out.push({
            ...base,
            medicineCode: parsedRow.code,
            batchNumber: parsedRow.batchNumber,
            errorCode,
            errorField,
          });
        const med = byCode.get(parsedRow.code.toLowerCase());
        if (!med) {
          fail('MEDICINE_NOT_FOUND', 'code');
          continue;
        }
        if (!med.active) {
          fail('MEDICINE_INACTIVE', 'code');
          continue;
        }
        if (off.has(med.id)) {
          fail('MEDICINE_OFF_FOR_BRANCH', 'code');
          continue;
        }
        if (parsedRow.enteredUnit === 'BOX' && !med.packsPerBox) {
          fail('ENTRY_UNIT_NOT_AVAILABLE', 'unit');
          continue;
        }
        let lineTotal: number;
        try {
          lineTotal = computeReceiptLine(med, {
            enteredUnit: parsedRow.enteredUnit,
            enteredQuantity: parsedRow.enteredQuantity,
            freeQuantity: 0,
            enteredPricePaise: parsedRow.enteredPricePaise,
            mrpPerPackPaise: parsedRow.mrpPerPackPaise,
          }).lineTotalPaise;
        } catch (error) {
          if (error instanceof StockEngineError) {
            fail('LINE_TOO_LARGE', 'quantity');
            continue;
          }
          throw error;
        }
        const key = `${med.id}|${parsedRow.batchNumber}`;
        if (seen.has(key)) {
          fail('DUPLICATE_BATCH_IN_FILE', 'batch');
          continue;
        }
        seen.add(key);
        const have = existing.get(key);
        if (have) {
          if (iso(have.expiryDate) !== parsedRow.expiryDate) {
            fail('EXPIRY_MISMATCH', 'expiry');
            continue;
          }
          if (have.mrpPerPackPaise !== parsedRow.mrpPerPackPaise) {
            fail('MRP_MISMATCH', 'mrp');
            continue;
          }
          if (have.unitsPerPack !== med.unitsPerPack || have.packsPerBox !== med.packsPerBox) {
            fail('PACK_STRUCTURE_CHANGED', 'code');
            continue;
          }
        }
        totalPaise += BigInt(lineTotal);
        out.push({
          ...base,
          medicineCode: parsedRow.code,
          medicineId: med.id,
          batchNumber: parsedRow.batchNumber,
          expiryDate: new Date(`${parsedRow.expiryDate}T00:00:00.000Z`),
          enteredUnit: parsedRow.enteredUnit,
          enteredQuantity: parsedRow.enteredQuantity,
          enteredPricePaise: parsedRow.enteredPricePaise,
          mrpPerPackPaise: parsedRow.mrpPerPackPaise,
        });
      }
      const errorRows = out.filter((o) => o.errorCode).length;
      const created = await tx.pharmacyOpeningImport.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          fileName,
          fileSha256: sha256,
          totalRows: out.length,
          errorRows,
          totalPaise,
          createdBy: actor.userId,
        },
      });
      await tx.pharmacyOpeningImportRow.createMany({
        data: out.map((o) => ({ ...o, importId: created.id })),
      });
      return { ...this.view(created), postedForPeriod: await this.postedFor(tx, actor, ctx.today) };
    }, LONG_JOB);
  }

  /** Has this branch already posted an opening import for the current financial year? */
  private async postedFor(tx: TenantTx, actor: PharmacyActor, today: string): Promise<boolean> {
    const row = await tx.pharmacyOpeningImport.findFirst({
      where: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        status: 'POSTED',
        period: financialYearOf(today),
      },
      select: { id: true },
    });
    return row !== null;
  }

  // ------------------------------------------------------------------------------------------ read

  async list(actor: PharmacyActor, page = 1) {
    const take = C.listPageSize;
    const skip = (Math.max(page, 1) - 1) * take;
    return this.tenantDb.withTenant(async (tx) => {
      const where = { tenantId: actor.tenantId, branchId: actor.branchId };
      const [total, rows] = await Promise.all([
        tx.pharmacyOpeningImport.count({ where }),
        tx.pharmacyOpeningImport.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      ]);
      return {
        total,
        page: Math.max(page, 1),
        pageSize: take,
        items: rows.map((r) => this.view(r)),
      };
    });
  }

  async get(
    actor: PharmacyActor,
    id: string,
    q: { filter?: string; page?: number; pageSize?: number },
  ) {
    const pageSize = Math.min(Math.max(q.pageSize ?? C.rowsPageSize, 1), C.rowsMaxPageSize);
    const page = Math.max(q.page ?? 1, 1);
    return this.tenantDb.withTenant(async (tx) => {
      const row = await tx.pharmacyOpeningImport.findFirst({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
      });
      if (!row) return notFound();
      const ctx = await this.ctxOf(tx, actor);
      const where = {
        tenantId: actor.tenantId,
        importId: id,
        ...(q.filter === 'errors' ? { errorCode: { not: null } } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.pharmacyOpeningImportRow.count({ where }),
        tx.pharmacyOpeningImportRow.findMany({
          where,
          orderBy: { rowNumber: 'asc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      return {
        ...this.view(row),
        postedForPeriod: await this.postedFor(tx, actor, ctx.today),
        rows: {
          total,
          page,
          pageSize,
          items: rows.map((r) => ({
            rowNumber: r.rowNumber,
            raw: r.raw,
            errorCode: r.errorCode,
            errorField: r.errorField,
          })),
        },
      };
    });
  }

  /** The rows with an error as an Excel file: the template columns again, plus the row number and the problem. */
  async errorsFile(actor: PharmacyActor, id: string): Promise<Buffer> {
    const rows = await this.tenantDb.withTenant(async (tx) => {
      const row = await tx.pharmacyOpeningImport.findFirst({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
        select: { id: true },
      });
      if (!row) return notFound();
      return tx.pharmacyOpeningImportRow.findMany({
        where: { tenantId: actor.tenantId, importId: id, errorCode: { not: null } },
        orderBy: { rowNumber: 'asc' },
      });
    });
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Rows with errors');
    sheet.columns = [
      ...OPENING_STOCK_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: 26 })),
      { header: 'Row in your file', key: 'rowNumber', width: 16 },
      { header: 'Problem', key: 'problem', width: 70 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const r of rows) {
      const raw = (r.raw ?? {}) as Record<string, string>;
      const line: Record<string, ExcelJS.CellValue> = {};
      for (const c of OPENING_STOCK_COLUMNS) {
        const v = raw[c.key] ?? '';
        // always text, never a formula (a cell that starts with = + - or @ is just those characters)
        if (v !== '') line[c.key] = { richText: [{ text: v }] };
      }
      line.rowNumber = r.rowNumber;
      line.problem = {
        richText: [{ text: OPENING_ROW_MESSAGES[r.errorCode ?? ''] ?? r.errorCode ?? '' }],
      };
      sheet.addRow(line);
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  // ------------------------------------------------------------------------------------------ approve (post)

  async approve(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const row = await this.lockImport(tx, actor, id);
      // a second click, or a second request at the same moment: it is already done, nothing more is posted
      if (row.status === 'POSTED') return this.view(row);
      if (row.status === 'UNDONE') return conflict('ALREADY_UNDONE');
      if (row.errorRows > 0) return conflict('HAS_ERRORS');
      const ctx = await this.ctxOf(tx, actor);
      const period = financialYearOf(ctx.today);
      if (await this.postedFor(tx, actor, ctx.today)) return conflict('ALREADY_POSTED_FOR_PERIOD');

      const supplierId = await this.supplierOf(tx, actor);
      const rows = await tx.pharmacyOpeningImportRow.findMany({
        where: { tenantId: actor.tenantId, importId: id, errorCode: null },
        orderBy: { rowNumber: 'asc' },
      });
      const reference = { type: C.referenceType, id };
      for (let i = 0; i * C.chunkSize < rows.length; i++) {
        const chunk = rows.slice(i * C.chunkSize, (i + 1) * C.chunkSize);
        await asHttp(() =>
          this.engine.receiveGoods(tx, ctx, {
            supplierId,
            supplierInvoiceNo: `${C.invoicePrefix}-${id}-${i + 1}`,
            receivedDate: ctx.today,
            note: C.receiptNote,
            idempotencyKey: `open-${id}-${i + 1}`,
            reference,
            lines: chunk.map((r) => ({
              medicineId: r.medicineId!,
              batchNumber: r.batchNumber!,
              expiryDate: iso(r.expiryDate!),
              enteredUnit: r.enteredUnit as 'BOX' | 'PACK' | 'UNIT',
              enteredQuantity: r.enteredQuantity!,
              freeQuantity: 0,
              enteredPricePaise: r.enteredPricePaise!,
              mrpPerPackPaise: r.mrpPerPackPaise!,
            })),
          }),
        );
      }
      let posted;
      try {
        posted = await tx.pharmacyOpeningImport.update({
          where: { tenantId_id: { tenantId: actor.tenantId, id } },
          data: { status: 'POSTED', period, postedBy: actor.userId, postedAt: this.clock.now() },
        });
      } catch (error) {
        // two different files approved at the same moment for the same branch and year: the unique index lets one win;
        // this one answers 409 (the whole transaction, stock included, is rolled back as the error leaves)
        if ((error as { code?: string } | null)?.code === 'P2002') {
          return conflict('ALREADY_POSTED_FOR_PERIOD');
        }
        throw error;
      }
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: AUDIT.post.action,
          entityType: AUDIT.post.entityType,
          entityId: id,
          reason: 'Opening stock posted',
          metadata: { kind: 'POST', rows: rows.length },
        },
      });
      return this.view(posted);
    }, LONG_JOB);
  }

  /** The placeholder supplier every opening receipt is booked to; made once for the hospital. */
  private async supplierOf(tx: TenantTx, actor: PharmacyActor): Promise<string> {
    const have = await tx.pharmacySupplier.findFirst({
      where: { tenantId: actor.tenantId, code: C.supplierCode },
      select: { id: true, active: true },
    });
    if (have) return have.active ? have.id : conflict('SUPPLIER_INACTIVE');
    const made = await tx.pharmacySupplier.create({
      data: { tenantId: actor.tenantId, code: C.supplierCode, name: C.supplierName },
      select: { id: true },
    });
    return made.id;
  }

  // ------------------------------------------------------------------------------------------ undo

  /**
   * Undoes the whole import: every batch it filled is reduced by exactly what the import added (an ADJUSTMENT
   * linked to the import). If any of that stock has already moved, nothing is undone.
   */
  async undo(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const row = await this.lockImport(tx, actor, id);
      if (row.status === 'UNDONE') return this.view(row);
      if (row.status !== 'POSTED') return conflict('NOT_POSTED');
      const ctx = await this.ctxOf(tx, actor);
      const movements = await tx.pharmacyStockMovement.findMany({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          referenceType: C.referenceType,
          referenceId: id,
          movementType: 'PURCHASE',
        },
        orderBy: { batchId: 'asc' },
        select: { id: true, batchId: true, quantityDelta: true },
      });
      for (const m of movements) {
        try {
          await this.engine.adjust(tx, ctx, {
            batchId: m.batchId,
            delta: -m.quantityDelta,
            reason: C.undoReason,
            idempotencyKey: `undo-${id}-${m.id}`,
            reference: { type: C.undoReferenceType, id },
          });
        } catch (error) {
          if (error instanceof StockEngineError && error.code === 'INSUFFICIENT_STOCK') {
            // the transaction rolls back: no batch is reduced
            return conflict('STOCK_ALREADY_MOVED');
          }
          if (error instanceof StockEngineError) return asHttp(() => Promise.reject(error));
          throw error;
        }
      }
      const undone = await tx.pharmacyOpeningImport.update({
        where: { tenantId_id: { tenantId: actor.tenantId, id } },
        data: { status: 'UNDONE', undoneBy: actor.userId, undoneAt: this.clock.now() },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: AUDIT.undo.action,
          entityType: AUDIT.undo.entityType,
          entityId: id,
          reason: 'Opening stock import undone',
          metadata: { kind: 'UNDO', batches: movements.length },
        },
      });
      return this.view(undone);
    }, LONG_JOB);
  }
}
