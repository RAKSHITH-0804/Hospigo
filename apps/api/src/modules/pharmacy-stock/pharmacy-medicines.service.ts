import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { Prisma } from '../../generated/prisma';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import {
  PHARMACY_MEDICINE_EXPORT_COLUMNS,
  PHARMACY_MEDICINE_SCHEDULES,
  PHARMACY_MEDICINE_UNITS,
  PHARMACY_PACK_UNITS,
  PHARMACY_MEDICINES_AUDIT as AUDIT,
  PHARMACY_MEDICINES_CONFIG as C,
  isMedicineSchedule,
} from './pharmacy-medicines.config';
import {
  parseBranchToggle,
  parseMedicineCreate,
  parseMedicinePatch,
  type MedicinePatch,
} from './pharmacy-medicines.rules';
import { PHARMACY_MODULE_CODE, PHARMACY_PERMISSION } from './pharmacy-stock.config';
import { lockMedicineBranch } from './engine/stock-locks';
import { conflict, forbidden, invalid, notFound, parsed } from './pharmacy-errors';

export type PharmacyActor = { tenantId: string; userId: string; branchId: string };

export type MedicineView = {
  id: string;
  code: string;
  name: string;
  composition: string | null;
  form: string | null;
  active: boolean;
  strength: string | null;
  unit: string | null;
  unitsPerPack: number;
  packsPerBox: number | null;
  packUnit: string | null;
  canBeSoldLoose: boolean;
  manufacturer: string | null;
  schedule: string;
  hsnCode: string | null;
  reorderLevel: number;
  /** basis points; null = not set (the counter refuses to sell it) */
  gstRateBp: number | null;
  expiryStopMonths: number | null;
  /** Branches where the medicine is switched off (no row = enabled everywhere). */
  disabledBranchIds: string[];
};

export type MedicineListQuery = {
  q?: string;
  active?: string;
  schedule?: string;
  /** With branchEnabled: the branch the filter is about. */
  branchId?: string;
  /** 'yes' = enabled in that branch, 'no' = switched off there. */
  branchEnabled?: string;
  page?: number;
  pageSize?: number;
};

type Row = Prisma.MedicineGetPayload<{
  include: { branchSettings: { select: { branchId: true; enabled: true } } };
}>;

const WITH_BRANCHES = {
  branchSettings: { where: { enabled: false }, select: { branchId: true, enabled: true } },
} as const;

function view(r: Row): MedicineView {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    composition: r.composition,
    form: r.form,
    active: r.active,
    strength: r.strength,
    unit: r.unit,
    unitsPerPack: r.unitsPerPack,
    packsPerBox: r.packsPerBox,
    packUnit: r.packUnit,
    canBeSoldLoose: r.canBeSoldLoose,
    manufacturer: r.manufacturer,
    schedule: r.schedule,
    hsnCode: r.hsnCode,
    reorderLevel: r.reorderLevel,
    gstRateBp: r.gstRateBp,
    expiryStopMonths: r.expiryStopMonths,
    disabledBranchIds: r.branchSettings.filter((b) => !b.enabled).map((b) => b.branchId),
  };
}

const isUniqueViolation = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === 'P2002';

/**
 * The medicine master of the hospital (Pharmacy P1-1): one list per hospital, each branch may switch
 * medicines off for itself. A medicine is never deleted (prescriptions point at it), only switched off,
 * and its code never changes. The hospital always comes from the verified token, never from the request.
 */
@Injectable()
export class PharmacyMedicinesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
  ) {}

  async list(actor: PharmacyActor, query: MedicineListQuery) {
    const active = query.active ?? '';
    if (active !== '' && active !== 'true' && active !== 'false') {
      return invalid('active', 'ACTIVE_INVALID');
    }
    const schedule = query.schedule ?? '';
    if (schedule !== '' && !isMedicineSchedule(schedule)) {
      return invalid('schedule', 'SCHEDULE_INVALID');
    }
    const branchEnabled = query.branchEnabled ?? '';
    if (branchEnabled !== '' && branchEnabled !== 'yes' && branchEnabled !== 'no') {
      return invalid('branchEnabled', 'BRANCH_ENABLED_INVALID');
    }
    const branchId = (query.branchId ?? '').trim();
    if (branchEnabled !== '' && !C.idPattern.test(branchId)) {
      return invalid('branchId', 'BRANCH_REQUIRED');
    }
    const q = (query.q ?? '').trim().slice(0, C.searchMaxLength);
    const rawSize = Number.isFinite(query.pageSize)
      ? Number(query.pageSize)
      : C.listDefaultPageSize;
    const pageSize = Math.min(Math.max(Math.trunc(rawSize), 1), C.listMaxPageSize);
    const page = Math.max(Math.trunc(Number.isFinite(query.page) ? Number(query.page) : 1), 1);

    return this.tenantDb.withTenant(async (tx) => {
      const branches = await tx.branch.findMany({
        where: { tenantId: actor.tenantId, isActive: true },
        orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
        select: { id: true, code: true, name: true },
      });
      if (branchEnabled !== '' && !branches.some((b) => b.id === branchId)) {
        return invalid('branchId', 'BRANCH_NOT_FOUND');
      }
      const where: Prisma.MedicineWhereInput = {
        tenantId: actor.tenantId,
        ...(active !== '' ? { active: active === 'true' } : {}),
        ...(schedule !== ''
          ? { schedule: schedule as (typeof PHARMACY_MEDICINE_SCHEDULES)[number] }
          : {}),
        ...(branchEnabled === 'no'
          ? { branchSettings: { some: { branchId, enabled: false } } }
          : branchEnabled === 'yes'
            ? { NOT: { branchSettings: { some: { branchId, enabled: false } } } }
            : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { code: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const total = await tx.medicine.count({ where });
      const rows = await tx.medicine.findMany({
        where,
        include: WITH_BRANCHES,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      const canEdit = await this.access.permittedBranches(
        PHARMACY_PERMISSION.mastersWrite,
        PHARMACY_MODULE_CODE,
      );
      return {
        items: rows.map(view),
        total,
        page,
        pageSize,
        units: [...PHARMACY_MEDICINE_UNITS],
        packUnits: [...PHARMACY_PACK_UNITS],
        schedules: [...PHARMACY_MEDICINE_SCHEDULES],
        branches: branches.map((b) => ({ ...b, canEdit: canEdit.includes(b.id) })),
      };
    });
  }

  async one(actor: PharmacyActor, id: string): Promise<MedicineView> {
    return this.tenantDb.withTenant(async (tx) => {
      const row = await tx.medicine.findFirst({
        where: { id, tenantId: actor.tenantId },
        include: WITH_BRANCHES,
      });
      return row ? view(row) : notFound();
    });
  }

  /**
   * The pack-structure lock: a medicine with any stock batch (in any branch, whatever its quantity) cannot change
   * its unit, units per pack or packs per box. A different pack is a new medicine entry. The database refuses the
   * same change in a trigger (medicines_pack_structure_lock), so no other path can get around it.
   */
  protected async hasStockBatches(
    tx: TenantTx,
    tenantId: string,
    medicineId: string,
  ): Promise<boolean> {
    return (await tx.pharmacyStockBatch.count({ where: { tenantId, medicineId }, take: 1 })) > 0;
  }

  async create(actor: PharmacyActor, body: unknown): Promise<MedicineView> {
    const input = parsed(() => parseMedicineCreate(body));
    try {
      const id = await this.tenantDb.withTenant(async (tx) => {
        const taken = await tx.medicine.findFirst({
          where: { tenantId: actor.tenantId, code: { equals: input.code, mode: 'insensitive' } },
          select: { id: true },
        });
        if (taken) {
          return conflict('CODE_USED');
        }
        const created = await tx.medicine.create({
          data: { tenantId: actor.tenantId, ...input },
          select: { id: true },
        });
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            action: AUDIT.action,
            entityType: AUDIT.entityType,
            entityId: created.id,
            reason: 'Pharmacy medicine list changed',
            metadata: { kind: 'CREATE' },
          },
        });
        return created.id;
      });
      return await this.one(actor, id);
    } catch (error) {
      // Two creates of the same code at the same moment: the database lets one in.
      if (isUniqueViolation(error)) {
        return conflict('CODE_USED');
      }
      throw error;
    }
  }

  async update(actor: PharmacyActor, id: string, body: unknown): Promise<MedicineView> {
    const patch: MedicinePatch = parsed(() => parseMedicinePatch(body));
    await this.tenantDb.withTenant(async (tx) => {
      const row = await tx.medicine.findFirst({ where: { id, tenantId: actor.tenantId } });
      if (!row) {
        return notFound();
      }
      if (patch.code !== undefined && patch.code !== row.code) {
        return invalid('code', 'CODE_CANNOT_CHANGE');
      }
      const { code: _code, ...fields } = patch;
      // The loose flag follows the pack: one unit per pack cannot be sold loose.
      const nextUnits = fields.unitsPerPack ?? row.unitsPerPack;
      if (fields.canBeSoldLoose === true && nextUnits <= 1) {
        return invalid('canBeSoldLoose', 'LOOSE_NEEDS_MANY_UNITS');
      }
      if (nextUnits <= 1 && fields.canBeSoldLoose === undefined && row.canBeSoldLoose) {
        fields.canBeSoldLoose = false;
      }
      // The pack STRUCTURE (unit, units per pack, packs per box) cannot change once the medicine has
      // stock: a different structure is a new medicine entry (the lock is wired to the stock tables in P1-3).
      const structureChanges =
        (fields.unit !== undefined && fields.unit !== row.unit) ||
        (fields.unitsPerPack !== undefined && fields.unitsPerPack !== row.unitsPerPack) ||
        (fields.packsPerBox !== undefined && fields.packsPerBox !== row.packsPerBox);
      if (structureChanges && (await this.hasStockBatches(tx, actor.tenantId, id))) {
        return conflict('PACK_STRUCTURE_LOCKED');
      }
      const changed = (Object.keys(fields) as Array<keyof typeof fields>)
        .filter((k) => fields[k] !== row[k])
        .sort();
      if (changed.length === 0) {
        return undefined;
      }
      await tx.medicine.update({ where: { id }, data: fields });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: AUDIT.action,
          entityType: AUDIT.entityType,
          entityId: id,
          reason: 'Pharmacy medicine list changed',
          metadata: { kind: 'UPDATE', changed },
        },
      });
      return undefined;
    });
    return this.one(actor, id);
  }

  /**
   * Switches a medicine on or off for ONE branch. The caller must hold the write permission on that
   * branch (a Branch Admin cannot change another branch). Safe to repeat and to run twice at once.
   */
  async setBranch(
    actor: PharmacyActor,
    id: string,
    branchId: string,
    body: unknown,
  ): Promise<MedicineView> {
    const { enabled } = parsed(() => parseBranchToggle(body));
    const allowed = await this.access.permittedBranches(
      PHARMACY_PERMISSION.mastersWrite,
      PHARMACY_MODULE_CODE,
    );
    // Two first-time switches of the same medicine and branch at the same moment: the database lets one
    // row in and the other sees a duplicate; it simply runs again and finds the row.
    for (let attempt = 1; ; attempt += 1) {
      try {
        await this.switchBranch(actor, id, branchId, enabled, allowed);
        break;
      } catch (error) {
        if (!isUniqueViolation(error) || attempt >= 3) {
          throw error;
        }
      }
    }
    return this.one(actor, id);
  }

  private async switchBranch(
    actor: PharmacyActor,
    id: string,
    branchId: string,
    enabled: boolean,
    allowed: string[],
  ): Promise<void> {
    await this.tenantDb.withTenant(async (tx) => {
      // one at a time with a receipt of the same medicine in this branch (see stock-locks.ts)
      await lockMedicineBranch(tx, actor.tenantId, branchId, id);
      const medicine = await tx.medicine.findFirst({
        where: { id, tenantId: actor.tenantId },
        select: { id: true },
      });
      if (!medicine) {
        return notFound();
      }
      const branch = await tx.branch.findFirst({
        where: { id: branchId, tenantId: actor.tenantId },
        select: { id: true },
      });
      if (!branch) {
        return invalid('branchId', 'BRANCH_NOT_FOUND');
      }
      if (!allowed.includes(branchId)) {
        return forbidden('BRANCH_NOT_ALLOWED');
      }
      const key = {
        tenantId_branchId_medicineId: { tenantId: actor.tenantId, branchId, medicineId: id },
      };
      const existing = await tx.pharmacyBranchMedicine.findUnique({ where: key });
      if ((existing?.enabled ?? true) === enabled) {
        return undefined;
      }
      await tx.pharmacyBranchMedicine.upsert({
        where: key,
        create: { tenantId: actor.tenantId, branchId, medicineId: id, enabled },
        update: { enabled },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: AUDIT.action,
          entityType: AUDIT.entityType,
          entityId: id,
          branchId,
          reason: 'Pharmacy medicine list changed',
          metadata: { kind: 'BRANCH', changed: ['branchEnabled'] },
        },
      });
      return undefined;
    });
  }

  /** The whole list as an Excel file with the same columns the import reads. */
  async exportXlsx(actor: PharmacyActor): Promise<Buffer> {
    // Every medicine, read page by page in one transaction (a consistent list, and never cut short).
    const rows = await this.tenantDb.withTenant(async (tx) => {
      const all: Awaited<ReturnType<typeof tx.medicine.findMany>> = [];
      for (;;) {
        const page = await tx.medicine.findMany({
          where: { tenantId: actor.tenantId },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip: all.length,
          take: C.exportPageSize,
        });
        all.push(...page);
        if (page.length < C.exportPageSize) {
          return all;
        }
      }
    });
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Data');
    sheet.columns = PHARMACY_MEDICINE_EXPORT_COLUMNS.map((c) => ({
      header: c.header,
      key: c.key,
      width: 24,
    }));
    sheet.getRow(1).font = { bold: true };
    for (const m of rows) {
      const values: Record<string, ExcelJS.CellValue> = {
        code: m.code,
        name: m.name,
        composition: m.composition,
        form: m.form,
        active: m.active ? 'Yes' : 'No',
        strength: m.strength,
        unit: m.unit,
        unitsPerPack: m.unitsPerPack,
        packsPerBox: m.packsPerBox,
        packUnit: m.packUnit,
        canBeSoldLoose: m.canBeSoldLoose ? 'Yes' : 'No',
        manufacturer: m.manufacturer,
        schedule: m.schedule,
        hsnCode: m.hsnCode,
        reorderLevel: m.reorderLevel,
        gstRatePercent: m.gstRateBp === null ? null : m.gstRateBp / 100,
        expiryStopMonths: m.expiryStopMonths,
      };
      const row: Record<string, ExcelJS.CellValue> = {};
      for (const [key, value] of Object.entries(values)) {
        if (value === null || value === '') continue;
        // Text is always written as TEXT, never as a formula (a name that starts with "=" stays text).
        row[key] = typeof value === 'string' ? { richText: [{ text: value }] } : value;
      }
      sheet.addRow(row);
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}
