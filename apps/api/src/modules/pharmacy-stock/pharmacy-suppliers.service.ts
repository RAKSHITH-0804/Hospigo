import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { Prisma } from '../../generated/prisma';
import { TenantDb } from '../../database/tenant-db';
import { conflict, invalid, notFound, parsed } from './pharmacy-errors';
import type { PharmacyActor } from './pharmacy-medicines.service';
import {
  PHARMACY_SUPPLIER_EXPORT_COLUMNS,
  PHARMACY_SUPPLIERS_AUDIT as AUDIT,
  PHARMACY_SUPPLIERS_CONFIG as C,
} from './pharmacy-suppliers.config';
import {
  parseSupplierCreate,
  parseSupplierPatch,
  type SupplierPatch,
} from './pharmacy-suppliers.rules';

export type SupplierView = {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  drugLicenceNo: string | null;
  active: boolean;
};

export type SupplierListQuery = {
  q?: string;
  active?: string;
  page?: number;
  pageSize?: number;
};

function view(r: SupplierView): SupplierView {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    contactPerson: r.contactPerson,
    phone: r.phone,
    email: r.email,
    address: r.address,
    gstin: r.gstin,
    drugLicenceNo: r.drugLicenceNo,
    active: r.active,
  };
}

const isUniqueViolation = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === 'P2002';

/**
 * The supplier master of the hospital (Pharmacy P1-2): one list per hospital. A supplier is never
 * deleted (goods receipts will point at it), only switched off, and its code never changes. The hospital
 * always comes from the verified token, never from the request.
 */
@Injectable()
export class PharmacySuppliersService {
  constructor(private readonly tenantDb: TenantDb) {}

  async list(actor: PharmacyActor, query: SupplierListQuery) {
    const active = query.active ?? '';
    if (active !== '' && active !== 'true' && active !== 'false') {
      return invalid('active', 'ACTIVE_INVALID');
    }
    const q = (query.q ?? '').trim().slice(0, C.searchMaxLength);
    const rawSize = Number.isFinite(query.pageSize)
      ? Number(query.pageSize)
      : C.listDefaultPageSize;
    const pageSize = Math.min(Math.max(Math.trunc(rawSize), 1), C.listMaxPageSize);
    const page = Math.max(Math.trunc(Number.isFinite(query.page) ? Number(query.page) : 1), 1);
    const where: Prisma.PharmacySupplierWhereInput = {
      tenantId: actor.tenantId,
      ...(active !== '' ? { active: active === 'true' } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { code: { contains: q, mode: 'insensitive' } },
              { contactPerson: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return this.tenantDb.withTenant(async (tx) => {
      const total = await tx.pharmacySupplier.count({ where });
      const rows = await tx.pharmacySupplier.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return { items: rows.map(view), total, page, pageSize };
    });
  }

  async one(actor: PharmacyActor, id: string): Promise<SupplierView> {
    return this.tenantDb.withTenant(async (tx) => {
      const row = await tx.pharmacySupplier.findFirst({ where: { id, tenantId: actor.tenantId } });
      return row ? view(row) : notFound();
    });
  }

  async create(actor: PharmacyActor, body: unknown): Promise<SupplierView> {
    const input = parsed(() => parseSupplierCreate(body));
    try {
      const id = await this.tenantDb.withTenant(async (tx) => {
        const taken = await tx.pharmacySupplier.findFirst({
          where: { tenantId: actor.tenantId, code: { equals: input.code, mode: 'insensitive' } },
          select: { id: true },
        });
        if (taken) {
          return conflict('CODE_USED');
        }
        const created = await tx.pharmacySupplier.create({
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
            reason: 'Pharmacy supplier list changed',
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

  async update(actor: PharmacyActor, id: string, body: unknown): Promise<SupplierView> {
    const patch: SupplierPatch = parsed(() => parseSupplierPatch(body));
    await this.tenantDb.withTenant(async (tx) => {
      const row = await tx.pharmacySupplier.findFirst({ where: { id, tenantId: actor.tenantId } });
      if (!row) {
        return notFound();
      }
      if (patch.code !== undefined && patch.code !== row.code) {
        return invalid('code', 'CODE_CANNOT_CHANGE');
      }
      const { code: _code, ...fields } = patch;
      const changed = (Object.keys(fields) as Array<keyof typeof fields>)
        .filter((k) => fields[k] !== row[k])
        .sort();
      if (changed.length === 0) {
        return undefined;
      }
      await tx.pharmacySupplier.update({ where: { id }, data: fields });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: AUDIT.action,
          entityType: AUDIT.entityType,
          entityId: id,
          reason: 'Pharmacy supplier list changed',
          metadata: { kind: 'UPDATE', changed },
        },
      });
      return undefined;
    });
    return this.one(actor, id);
  }

  /** The whole list as an Excel file with the same columns the import reads. */
  async exportXlsx(actor: PharmacyActor): Promise<Buffer> {
    // Every supplier, read page by page in one transaction (a consistent list, and never cut short).
    const rows = await this.tenantDb.withTenant(async (tx) => {
      const all: Awaited<ReturnType<typeof tx.pharmacySupplier.findMany>> = [];
      for (;;) {
        const page = await tx.pharmacySupplier.findMany({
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
    sheet.columns = PHARMACY_SUPPLIER_EXPORT_COLUMNS.map((c) => ({
      header: c.header,
      key: c.key,
      width: 24,
    }));
    sheet.getRow(1).font = { bold: true };
    for (const s of rows) {
      const values: Record<string, ExcelJS.CellValue> = {
        code: s.code,
        name: s.name,
        contactPerson: s.contactPerson,
        phone: s.phone,
        email: s.email,
        address: s.address,
        gstin: s.gstin,
        drugLicenceNo: s.drugLicenceNo,
        active: s.active ? 'Yes' : 'No',
      };
      const row: Record<string, ExcelJS.CellValue> = {};
      for (const [key, value] of Object.entries(values)) {
        if (value === null || value === '') continue;
        // Text is always written as TEXT, never as a formula (a name that starts with an equals sign stays text).
        row[key] = typeof value === 'string' ? { richText: [{ text: value }] } : value;
      }
      sheet.addRow(row);
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}
