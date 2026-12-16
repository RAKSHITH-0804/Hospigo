import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { PricesService } from '../opd-prices/prices.service';
import {
  RADIOLOGY_AUDIT,
  RADIOLOGY_CONFIG as C,
  RADIOLOGY_MODALITY_CODES,
} from '../radiology-core/radiology.config';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { conflict, invalid, notFound, parsed } from '../radiology-core/radiology-errors';
import { parseScanCreate, parseScanPatch } from './radiology-catalogue.rules';
import { RadiologyModalitiesService } from './radiology-modalities.service';

export type ScanView = {
  id: string;
  code: string;
  name: string;
  modality: string;
  active: boolean;
  contrastPossible: boolean;
  preparationNote: string | null;
  /** The price in force now, in paise (null: no price yet, so the scan cannot be billed). */
  pricePaise: number | null;
  priceFrom: string | null;
  /** A price already scheduled for a later date. */
  nextPricePaise: number | null;
  nextFrom: string | null;
};

export type ScanListQuery = {
  q?: string;
  modality?: string;
  active?: string;
  page?: number;
  pageSize?: number;
};

const isUniqueViolation = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === 'P2002';

type ItemRow = {
  id: string;
  code: string;
  name: string;
  modality: string | null;
  active: boolean;
  radiologyProfile: { contrastPossible: boolean; preparationNote: string | null } | null;
};

/**
 * The scans of the hospital. A scan is a charge item of category RADIOLOGY (so its price history, bills and
 * numbers are the OPD ones) plus a profile row with what Radiology adds. Scans are never deleted, only switched
 * off. A new scan may only name a kind of scan Indigo has switched on for the hospital. A price never comes
 * from the bill screen: it is set here, through the OPD price history.
 */
@Injectable()
export class RadiologyScansService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly modalities: RadiologyModalitiesService,
    private readonly prices: PricesService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(actor: RadiologyActor, query: ScanListQuery) {
    const active = query.active ?? '';
    if (active !== '' && active !== 'true' && active !== 'false') {
      return invalid('active', 'ACTIVE_INVALID');
    }
    const modality = query.modality ?? '';
    if (modality !== '' && !(RADIOLOGY_MODALITY_CODES as readonly string[]).includes(modality)) {
      return invalid('modality', 'MODALITY_INVALID');
    }
    const q = (query.q ?? '').trim().slice(0, C.searchMaxLength);
    const pageSize = Math.min(
      Math.max(Math.trunc(query.pageSize ?? C.listDefaultPageSize), 1),
      C.listMaxPageSize,
    );
    const page = Math.max(Math.trunc(query.page ?? 1), 1);
    const where: Prisma.ChargeItemWhereInput = {
      tenantId: actor.tenantId,
      kind: 'INVESTIGATION',
      category: 'RADIOLOGY',
      ...(modality ? { modality } : {}),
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
      const total = await tx.chargeItem.count({ where });
      const rows = await tx.chargeItem.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          code: true,
          name: true,
          modality: true,
          active: true,
          radiologyProfile: { select: { contrastPossible: true, preparationNote: true } },
        },
      });
      const prices = await this.priceMap(
        tx,
        actor.tenantId,
        rows.map((r) => r.id),
      );
      const on = await this.modalities.enabledIn(tx, actor.tenantId);
      return {
        items: rows.map((r) => this.view(r, prices.get(r.id))),
        total,
        page,
        pageSize,
        modalities: RADIOLOGY_MODALITY_CODES.map((code) => ({ code, enabled: on.has(code) })),
      };
    });
  }

  async one(actor: RadiologyActor, id: string): Promise<ScanView> {
    return this.tenantDb.withTenant(async (tx) => {
      const row = await this.find(tx, actor.tenantId, id);
      if (!row) {
        return notFound();
      }
      const prices = await this.priceMap(tx, actor.tenantId, [id]);
      return this.view(row, prices.get(id));
    });
  }

  async create(actor: RadiologyActor, body: unknown): Promise<ScanView> {
    const input = parsed(() => parseScanCreate(body));
    try {
      const id = await this.tenantDb.withTenant(async (tx) => {
        const on = await this.modalities.enabledIn(tx, actor.tenantId);
        if (!on.has(input.modality)) {
          return conflict('MODALITY_NOT_ENABLED');
        }
        const taken = await tx.chargeItem.findFirst({
          where: { tenantId: actor.tenantId, code: { equals: input.code, mode: 'insensitive' } },
          select: { id: true },
        });
        if (taken) {
          return conflict('CODE_USED');
        }
        const item = await tx.chargeItem.create({
          data: {
            tenantId: actor.tenantId,
            code: input.code,
            name: input.name,
            kind: 'INVESTIGATION',
            category: 'RADIOLOGY',
            modality: input.modality,
          },
        });
        await tx.radiologyScanProfile.create({
          data: {
            tenantId: actor.tenantId,
            chargeItemId: item.id,
            contrastPossible: input.contrastPossible,
            preparationNote: input.preparationNote,
          },
        });
        if (input.pricePaise !== undefined) {
          await this.prices.changeChargeItemPriceInTx(
            tx,
            item.id,
            { amountPaise: input.pricePaise, effectiveFrom: input.priceFrom },
            actor,
          );
        }
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            branchId: actor.branchId,
            action: RADIOLOGY_AUDIT.scanCreate,
            entityType: 'charge_item',
            entityId: item.id,
            metadata: { modality: input.modality, priced: input.pricePaise !== undefined },
          },
        });
        return item.id;
      });
      return await this.one(actor, id);
    } catch (error) {
      if (isUniqueViolation(error)) {
        return conflict('CODE_USED');
      }
      throw error;
    }
  }

  async update(actor: RadiologyActor, id: string, body: unknown): Promise<ScanView> {
    const patch = parsed(() => parseScanPatch(body));
    await this.tenantDb.withTenant(async (tx) => {
      const item = await this.find(tx, actor.tenantId, id);
      if (!item) {
        return notFound();
      }
      if (patch.modality !== undefined && patch.modality !== item.modality) {
        const on = await this.modalities.enabledIn(tx, actor.tenantId);
        if (!on.has(patch.modality)) {
          return conflict('MODALITY_NOT_ENABLED');
        }
      }
      const itemData: Prisma.ChargeItemUpdateInput = {};
      if (patch.name !== undefined) itemData.name = patch.name;
      if (patch.modality !== undefined) itemData.modality = patch.modality;
      if (patch.active !== undefined) itemData.active = patch.active;
      if (Object.keys(itemData).length > 0) {
        await tx.chargeItem.update({ where: { id }, data: itemData });
      }
      if (patch.contrastPossible !== undefined || patch.preparationNote !== undefined) {
        const data = {
          ...(patch.contrastPossible !== undefined
            ? { contrastPossible: patch.contrastPossible }
            : {}),
          ...(patch.preparationNote !== undefined
            ? { preparationNote: patch.preparationNote }
            : {}),
        };
        await tx.radiologyScanProfile.upsert({
          where: { tenantId_chargeItemId: { tenantId: actor.tenantId, chargeItemId: id } },
          create: { tenantId: actor.tenantId, chargeItemId: id, ...data },
          update: data,
        });
      }
      if (patch.pricePaise !== undefined) {
        await this.prices.changeChargeItemPriceInTx(
          tx,
          id,
          { amountPaise: patch.pricePaise, effectiveFrom: patch.priceFrom },
          actor,
        );
      }
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: RADIOLOGY_AUDIT.scanUpdate,
          entityType: 'charge_item',
          entityId: id,
          // field names only, never what was typed
          metadata: { changed: Object.keys(patch).filter((k) => k !== 'priceFrom') },
        },
      });
    });
    return this.one(actor, id);
  }

  // ----------------------------------------------------------------------------------- helpers

  private find(tx: TenantTx, tenantId: string, id: string): Promise<ItemRow | null> {
    return tx.chargeItem.findFirst({
      where: { id, tenantId, kind: 'INVESTIGATION', category: 'RADIOLOGY' },
      select: {
        id: true,
        code: true,
        name: true,
        modality: true,
        active: true,
        radiologyProfile: { select: { contrastPossible: true, preparationNote: true } },
      },
    });
  }

  private async priceMap(
    tx: TenantTx,
    tenantId: string,
    ids: string[],
  ): Promise<
    Map<string, { cur?: { amount: number; from: Date }; next?: { amount: number; from: Date } }>
  > {
    const out = new Map<
      string,
      { cur?: { amount: number; from: Date }; next?: { amount: number; from: Date } }
    >();
    if (ids.length === 0) {
      return out;
    }
    const now = this.clock.now();
    const rows = await tx.chargeItemPrice.findMany({
      where: { tenantId, chargeItemId: { in: ids } },
      orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }],
      select: { chargeItemId: true, amountPaise: true, effectiveFrom: true },
    });
    for (const r of rows) {
      const entry = out.get(r.chargeItemId) ?? {};
      if (r.effectiveFrom <= now) {
        entry.cur ??= { amount: r.amountPaise, from: r.effectiveFrom };
      } else {
        // rows come newest first: the LAST future row seen is the nearest one
        entry.next = { amount: r.amountPaise, from: r.effectiveFrom };
      }
      out.set(r.chargeItemId, entry);
    }
    return out;
  }

  private view(
    r: ItemRow,
    price:
      { cur?: { amount: number; from: Date }; next?: { amount: number; from: Date } } | undefined,
  ): ScanView {
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      modality: r.modality ?? 'OTHER',
      active: r.active,
      contrastPossible: r.radiologyProfile?.contrastPossible ?? false,
      preparationNote: r.radiologyProfile?.preparationNote ?? null,
      pricePaise: price?.cur?.amount ?? null,
      priceFrom: price?.cur ? price.cur.from.toISOString() : null,
      nextPricePaise: price?.next?.amount ?? null,
      nextFrom: price?.next ? price.next.from.toISOString() : null,
    };
  }
}
