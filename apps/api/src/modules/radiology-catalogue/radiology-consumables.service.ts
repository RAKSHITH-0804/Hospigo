import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { RADIOLOGY_AUDIT, RADIOLOGY_CONFIG as C } from '../radiology-core/radiology.config';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { conflict, invalid, notFound, parsed } from '../radiology-core/radiology-errors';
import {
  parseConsumableAdjust,
  parseConsumableCreate,
  parseConsumablePatch,
} from './radiology-catalogue.rules';

export type ConsumableView = {
  id: string;
  code: string;
  name: string;
  kind: string;
  unit: string;
  onHand: number;
  lowStockLevel: number;
  /** True when the count has reached the low-stock level (a level of 0 never alerts). */
  low: boolean;
  active: boolean;
};

export type ConsumableListQuery = {
  q?: string;
  kind?: string;
  active?: string;
  lowOnly?: boolean;
  page?: number;
  pageSize?: number;
};

type Row = {
  id: string;
  code: string;
  name: string;
  kind: string;
  unit: string;
  onHand: number;
  lowStockLevel: number;
  active: boolean;
};

const isUniqueViolation = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === 'P2002';

export const isLow = (r: { onHand: number; lowStockLevel: number; active: boolean }): boolean =>
  r.active && r.lowStockLevel > 0 && r.onHand <= r.lowStockLevel;

function view(r: Row): ConsumableView {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    kind: r.kind,
    unit: r.unit,
    onHand: r.onHand,
    lowStockLevel: r.lowStockLevel,
    low: isLow(r),
    active: r.active,
  };
}

/**
 * Contrast and film of ONE branch (Option A: a single count per item, no batches or expiry). A count changes only
 * through a recorded move: an opening count, a manual adjustment that needs a written reason (this service), or
 * usage by the technician (a later step). The count never goes below zero. The branch always comes from the token.
 */
@Injectable()
export class RadiologyConsumablesService {
  constructor(private readonly tenantDb: TenantDb) {}

  async list(actor: RadiologyActor, query: ConsumableListQuery) {
    const kind = query.kind ?? '';
    if (kind !== '' && !['CONTRAST', 'FILM', 'OTHER'].includes(kind)) {
      return invalid('kind', 'KIND_INVALID');
    }
    const active = query.active ?? '';
    if (active !== '' && active !== 'true' && active !== 'false') {
      return invalid('active', 'ACTIVE_INVALID');
    }
    const q = (query.q ?? '').trim().slice(0, C.searchMaxLength);
    const pageSize = Math.min(
      Math.max(Math.trunc(query.pageSize ?? C.listDefaultPageSize), 1),
      C.listMaxPageSize,
    );
    const page = Math.max(Math.trunc(query.page ?? 1), 1);
    const where: Prisma.RadiologyConsumableWhereInput = {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      ...(kind ? { kind } : {}),
      ...(active !== '' ? { active: active === 'true' } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { code: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return this.tenantDb.withTenant(async (tx) => {
      if (query.lowOnly) {
        // low = active, a level above 0 and the count at or under it (a column against a column: checked in code)
        const ids = (await this.lowRows(tx, actor)).map((r) => r.id);
        where.id = { in: ids };
      }
      const total = await tx.radiologyConsumable.count({ where });
      const rows = await tx.radiologyConsumable.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return { items: rows.map(view), total, page, pageSize };
    });
  }

  /** Items at or under their low-stock level, for the dashboard (never more than the list limit). */
  async lowStock(actor: RadiologyActor): Promise<ConsumableView[]> {
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await this.lowRows(tx, actor);
      return rows.slice(0, C.listMaxPageSize).map(view);
    });
  }

  /** The active items of the branch whose count has reached their level (a level of 0 never alerts), by name. */
  private async lowRows(tx: TenantTx, actor: RadiologyActor): Promise<Row[]> {
    const rows = await tx.radiologyConsumable.findMany({
      where: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        active: true,
        lowStockLevel: { gt: 0 },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: C.consumableScanMax,
    });
    return rows.filter((r) => isLow(r));
  }

  async create(actor: RadiologyActor, body: unknown): Promise<ConsumableView> {
    const input = parsed(() => parseConsumableCreate(body));
    try {
      return await this.tenantDb.withTenant(async (tx) => {
        const taken = await tx.radiologyConsumable.findFirst({
          where: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            code: { equals: input.code, mode: 'insensitive' },
          },
          select: { id: true },
        });
        if (taken) {
          return conflict('CODE_USED');
        }
        const row = await tx.radiologyConsumable.create({
          data: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            code: input.code,
            name: input.name,
            kind: input.kind,
            unit: input.unit,
            lowStockLevel: input.lowStockLevel,
            onHand: input.openingQuantity,
          },
        });
        if (input.openingQuantity > 0) {
          await tx.radiologyConsumableMove.create({
            data: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              consumableId: row.id,
              moveType: 'OPENING',
              delta: input.openingQuantity,
              balanceAfter: input.openingQuantity,
              createdBy: actor.userId,
            },
          });
        }
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            branchId: actor.branchId,
            action: RADIOLOGY_AUDIT.consumableCreate,
            entityType: 'radiology_consumable',
            entityId: row.id,
            metadata: { kind: input.kind, opening: input.openingQuantity },
          },
        });
        return view(row);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return conflict('CODE_USED');
      }
      throw error;
    }
  }

  async update(actor: RadiologyActor, id: string, body: unknown): Promise<ConsumableView> {
    const patch = parsed(() => parseConsumablePatch(body));
    return this.tenantDb.withTenant(async (tx) => {
      const found = await tx.radiologyConsumable.findFirst({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
        select: { id: true },
      });
      if (!found) {
        return notFound();
      }
      const row = await tx.radiologyConsumable.update({ where: { id }, data: patch });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: RADIOLOGY_AUDIT.consumableUpdate,
          entityType: 'radiology_consumable',
          entityId: id,
          metadata: { changed: Object.keys(patch) },
        },
      });
      return view(row);
    });
  }

  /** A manual correction of the count. The reason is stored on the move; the audit keeps only the numbers. */
  async adjust(actor: RadiologyActor, id: string, body: unknown): Promise<ConsumableView> {
    const input = parsed(() => parseConsumableAdjust(body));
    return this.tenantDb.withTenant(async (tx) => {
      // ONE conditional update: the database takes the row lock, so two corrections at the same moment queue here and
      // the second works on the count the first left; a change that would take the count below zero changes nothing
      const changed = await tx.radiologyConsumable.updateMany({
        where: {
          id,
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          onHand: { gte: Math.max(-input.delta, 0), lte: C.quantityMax - Math.max(input.delta, 0) },
        },
        data: { onHand: { increment: input.delta } },
      });
      if (changed.count !== 1) {
        const exists = await tx.radiologyConsumable.findFirst({
          where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
          select: { onHand: true },
        });
        if (!exists) {
          return notFound();
        }
        return exists.onHand + input.delta < 0
          ? conflict('COUNT_WOULD_BE_NEGATIVE')
          : invalid('delta', 'OUT_OF_RANGE');
      }
      // still inside our own transaction, so this reads the count our update left
      const row = await tx.radiologyConsumable.findFirstOrThrow({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
      });
      const balance = row.onHand;
      await tx.radiologyConsumableMove.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          consumableId: id,
          moveType: 'ADJUSTMENT',
          delta: input.delta,
          balanceAfter: balance,
          reason: input.reason,
          createdBy: actor.userId,
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: RADIOLOGY_AUDIT.consumableAdjust,
          entityType: 'radiology_consumable',
          entityId: id,
          // numbers only, never the written reason
          metadata: { delta: input.delta, balanceAfter: balance },
        },
      });
      return view(row);
    });
  }

  /** The moves of one item, newest first (the reason is shown to staff who may see the stock). */
  async moves(actor: RadiologyActor, id: string, page: number, pageSize: number) {
    return this.tenantDb.withTenant(async (tx) => {
      const found = await tx.radiologyConsumable.findFirst({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
        select: { id: true },
      });
      if (!found) {
        return notFound();
      }
      const where = { tenantId: actor.tenantId, consumableId: id };
      const total = await tx.radiologyConsumableMove.count({ where });
      const rows = await tx.radiologyConsumableMove.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          moveType: true,
          delta: true,
          balanceAfter: true,
          reason: true,
          createdAt: true,
          creator: { select: { displayName: true } },
        },
      });
      return {
        items: rows.map((m) => ({
          id: m.id,
          moveType: m.moveType,
          delta: m.delta,
          balanceAfter: m.balanceAfter,
          reason: m.reason,
          at: m.createdAt.toISOString(),
          by: m.creator.displayName,
        })),
        total,
        page,
        pageSize,
      };
    });
  }
}
