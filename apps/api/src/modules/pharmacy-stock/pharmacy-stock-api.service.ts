import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { PharmacyNoticesService } from '../pharmacy-notices/pharmacy-notices.service';
import { breakdownUnits, signedBreakdown, type StockBreakdown } from './engine/stock-display';
import { StockEngine, type ReceiptResult, type StockCtx } from './engine/stock-engine.service';
import { daysToExpiry, isExpired, isNearExpiry } from './engine/stock-expiry';
import { computeReceiptLine } from './engine/stock-money';
import { hospitalToday, hospitalZone, isoDate as iso } from './engine/stock-time';
import { PO_NUMBER_FORMAT_DEFAULT } from './pharmacy-po-number';
import { invalid, notFound, parsed } from './pharmacy-errors';
import type { PharmacyActor } from './pharmacy-medicines.service';
import {
  PHARMACY_COST_PERMISSIONS,
  PHARMACY_STOCK_API_CONFIG as C,
  PHARMACY_STOCK_AUDIT as AUDIT,
  type BatchFilter,
  type OverviewFilter,
} from './pharmacy-stock-api.config';
import { asHttp, stockHttpError } from './pharmacy-stock-api.errors';
import { parseAdjust, parsePreview, parseReceipt, parseSettings } from './pharmacy-stock-api.rules';
import { PHARMACY_MODULE_CODE } from './pharmacy-stock.config';
import { StockEngineError } from './engine/stock-errors';

export type StockStatus = 'OK' | 'EXPIRING_SOON' | 'EXPIRED' | 'EMPTY' | 'NEGATIVE';

const clampPage = (n: number | undefined): number =>
  Math.max(Math.trunc(Number.isFinite(n) ? Number(n) : 1), 1);
const clampSize = (n: number | undefined): number =>
  Math.min(
    Math.max(Math.trunc(Number.isFinite(n) ? Number(n) : C.listDefaultPageSize), 1),
    C.listMaxPageSize,
  );
/** A search text made safe for ILIKE: the percent, underscore and backslash lose their meaning. */
const likeOf = (q: string): string => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

function statusOf(qty: number, expiry: string, today: string, soon: number): StockStatus {
  if (qty === 0) return 'EMPTY';
  // sold before the goods were entered: it stays flagged until a receipt offsets it
  if (qty < 0) return 'NEGATIVE';
  if (isExpired(expiry, today)) return 'EXPIRED';
  return isNearExpiry(expiry, today, soon) ? 'EXPIRING_SOON' : 'OK';
}

/**
 * The stock routes of the Pharmacy (P1-4a): what is on the shelf, the batches, receiving goods, correcting a batch
 * and the one setting. Hospital, branch and user come from the verified token only. Every stock change goes through
 * the stock engine. Cost prices are left out of the answer unless the caller may receive stock.
 */
@Injectable()
export class PharmacyStockApiService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly engine: StockEngine,
    private readonly notices: PharmacyNoticesService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // ------------------------------------------------------------------------------------------ helpers

  /** Cost prices are for people who may receive stock (checked on THIS branch, module on). */
  private async canSeeCost(actor: PharmacyActor): Promise<boolean> {
    for (const code of PHARMACY_COST_PERMISSIONS) {
      if (await this.access.can(code, actor.branchId, PHARMACY_MODULE_CODE)) return true;
    }
    return false;
  }

  /** The purchase order settings (no row: approval off and the default number format). */
  private async poSettingsOf(
    tx: TenantTx,
    tenantId: string,
  ): Promise<{ poRequiresApproval: boolean; poNumberFormat: string }> {
    const row = await tx.pharmacySettings.findUnique({
      where: { tenantId },
      select: { poRequiresApproval: true, poNumberFormat: true },
    });
    return {
      poRequiresApproval: row?.poRequiresApproval ?? false,
      poNumberFormat: row?.poNumberFormat ?? PO_NUMBER_FORMAT_DEFAULT,
    };
  }

  private async rxDaysOf(tx: TenantTx, tenantId: string): Promise<number> {
    const row = await tx.pharmacySettings.findUnique({
      where: { tenantId },
      select: { prescriptionValidDays: true },
    });
    return row?.prescriptionValidDays ?? C.prescriptionValidDefaultDays;
  }

  private async soonDaysOf(tx: TenantTx, tenantId: string): Promise<number> {
    const row = await tx.pharmacySettings.findUnique({
      where: { tenantId },
      select: { expiringSoonDays: true },
    });
    return row?.expiringSoonDays ?? C.expiringSoonDefaultDays;
  }

  /** The engine context: hospital day in the hospital zone, and the expiring-soon setting. */
  private async ctxOf(tx: TenantTx, actor: PharmacyActor): Promise<StockCtx> {
    const zone = await hospitalZone(tx, actor.tenantId);
    return {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      userId: actor.userId,
      today: hospitalToday(this.clock.now(), zone),
      expiringSoonDays: await this.soonDaysOf(tx, actor.tenantId),
    };
  }

  // ------------------------------------------------------------------------------------------ settings

  async getSettings(actor: PharmacyActor) {
    return this.tenantDb.withTenant(async (tx) => ({
      expiringSoonDays: await this.soonDaysOf(tx, actor.tenantId),
      defaultDays: C.expiringSoonDefaultDays,
      minDays: C.expiringSoonMinDays,
      maxDays: C.expiringSoonMaxDays,
      prescriptionValidDays: await this.rxDaysOf(tx, actor.tenantId),
      ...(await this.poSettingsOf(tx, actor.tenantId)),
      poNumberFormatDefault: PO_NUMBER_FORMAT_DEFAULT,
      prescriptionValidDefaultDays: C.prescriptionValidDefaultDays,
      prescriptionValidMinDays: C.prescriptionValidMinDays,
      prescriptionValidMaxDays: C.prescriptionValidMaxDays,
    }));
  }

  async putSettings(actor: PharmacyActor, body: unknown) {
    const input = parsed(() => parseSettings(body));
    await this.tenantDb.withTenant(async (tx) => {
      const soonBefore = await this.soonDaysOf(tx, actor.tenantId);
      const rxBefore = await this.rxDaysOf(tx, actor.tenantId);
      const changed: string[] = [];
      if (input.expiringSoonDays !== undefined && input.expiringSoonDays !== soonBefore) {
        changed.push('expiringSoonDays');
      }
      if (input.prescriptionValidDays !== undefined && input.prescriptionValidDays !== rxBefore) {
        changed.push('prescriptionValidDays');
      }
      const poBefore = await this.poSettingsOf(tx, actor.tenantId);
      if (
        input.poRequiresApproval !== undefined &&
        input.poRequiresApproval !== poBefore.poRequiresApproval
      ) {
        changed.push('poRequiresApproval');
      }
      if (input.poNumberFormat !== undefined && input.poNumberFormat !== poBefore.poNumberFormat) {
        changed.push('poNumberFormat');
      }
      if (changed.length === 0) return;
      const next = {
        expiringSoonDays: input.expiringSoonDays ?? soonBefore,
        prescriptionValidDays: input.prescriptionValidDays ?? rxBefore,
        poRequiresApproval: input.poRequiresApproval ?? poBefore.poRequiresApproval,
        poNumberFormat: input.poNumberFormat ?? poBefore.poNumberFormat,
      };
      await tx.pharmacySettings.upsert({
        where: { tenantId: actor.tenantId },
        create: { tenantId: actor.tenantId, ...next },
        update: next,
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: AUDIT.settings.action,
          entityType: AUDIT.settings.entityType,
          entityId: actor.tenantId,
          reason: 'Pharmacy settings changed',
          metadata: { changed },
        },
      });
    });
    return this.getSettings(actor);
  }

  // ------------------------------------------------------------------------------------------ availability

  /**
   * The doctor's stock check: for each asked medicine, how much can be sold in the caller's OWN branch today.
   * Expired stock is not counted; only the quantity is returned (no batch, expiry, cost or price). A medicine that
   * is switched off for the branch reads as not available.
   */
  async availability(actor: PharmacyActor, idsText: string | undefined) {
    const ids = [
      ...new Set(
        (idsText ?? '')
          .split(',')
          .map((v) => v.trim())
          .filter((v) => v !== ''),
      ),
    ];
    if (ids.length === 0) return invalid('medicineIds', 'REQUIRED');
    if (ids.length > C.availabilityMaxIds) return invalid('medicineIds', 'TOO_MANY');
    if (ids.some((id) => !C.idPattern.test(id))) return invalid('medicineIds', 'ID_INVALID');
    return this.tenantDb.withTenant(async (tx) => {
      const ctx = await this.ctxOf(tx, actor);
      const [medicines, off, batches] = await Promise.all([
        tx.medicine.findMany({
          where: { tenantId: actor.tenantId, id: { in: ids } },
          select: {
            id: true,
            unit: true,
            packUnit: true,
            unitsPerPack: true,
            packsPerBox: true,
            composition: true,
            strength: true,
          },
        }),
        tx.pharmacyBranchMedicine.findMany({
          where: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            medicineId: { in: ids },
            enabled: false,
          },
          select: { medicineId: true },
        }),
        tx.pharmacyStockBatch.findMany({
          where: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            medicineId: { in: ids },
            quantityOnHand: { gt: 0 },
            expiryDate: { gte: new Date(`${ctx.today}T00:00:00.000Z`) },
          },
          select: { medicineId: true, quantityOnHand: true },
        }),
      ]);
      const offSet = new Set(off.map((o) => o.medicineId));
      const units = new Map<string, number>();
      for (const b of batches)
        units.set(b.medicineId, (units.get(b.medicineId) ?? 0) + b.quantityOnHand);
      const sameInStock = await this.sameMedicineInStock(
        tx,
        actor,
        ctx.today,
        medicines.filter((m) => (offSet.has(m.id) ? 0 : (units.get(m.id) ?? 0)) === 0),
      );
      return {
        today: ctx.today,
        items: medicines.map((m) => {
          const available = offSet.has(m.id) ? 0 : (units.get(m.id) ?? 0);
          return {
            medicineId: m.id,
            availableUnits: available,
            available: breakdownUnits(available, m.unitsPerPack, m.packsPerBox),
            inStock: available > 0,
            offForBranch: offSet.has(m.id),
            // brand names only (never a quantity, price or batch) of medicines with the same composition and
            // strength that ARE in stock here; empty when this one is in stock or nothing matches
            sameInStock: sameInStock.get(m.id) ?? [],
            unit: m.unit,
            packUnit: m.packUnit,
            unitsPerPack: m.unitsPerPack,
            packsPerBox: m.packsPerBox,
          };
        }),
      };
    });
  }

  /**
   * For medicines that are NOT in stock here: the names of other active medicines with the same composition (the
   * generic name) and the same strength that can be sold in this branch today. Names only, at most three each.
   */
  private async sameMedicineInStock(
    tx: TenantTx,
    actor: PharmacyActor,
    today: string,
    notInStock: ReadonlyArray<{ id: string; composition: string | null; strength: string | null }>,
  ): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    const asked = notInStock
      .map((m) => ({
        id: m.id,
        composition: (m.composition ?? '').trim(),
        strength: (m.strength ?? '').trim(),
      }))
      .filter((m) => m.composition !== '');
    if (asked.length === 0) return result;
    const key = (composition: string, strength: string) =>
      `${composition.toLowerCase()}|${strength.toLowerCase()}`;
    const candidates = await tx.medicine.findMany({
      where: {
        tenantId: actor.tenantId,
        active: true,
        OR: asked.map((m) => ({
          composition: { equals: m.composition, mode: 'insensitive' as const },
          strength: m.strength === '' ? null : { equals: m.strength, mode: 'insensitive' as const },
        })),
      },
      select: { id: true, name: true, composition: true, strength: true },
      orderBy: { name: 'asc' },
    });
    if (candidates.length === 0) return result;
    const candidateIds = candidates.map((c) => c.id);
    const [stocked, off] = await Promise.all([
      tx.pharmacyStockBatch.findMany({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          medicineId: { in: candidateIds },
          quantityOnHand: { gt: 0 },
          expiryDate: { gte: new Date(`${today}T00:00:00.000Z`) },
        },
        select: { medicineId: true },
      }),
      tx.pharmacyBranchMedicine.findMany({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          medicineId: { in: candidateIds },
          enabled: false,
        },
        select: { medicineId: true },
      }),
    ]);
    const offIds = new Set(off.map((o) => o.medicineId));
    const sellable = new Set(stocked.map((b) => b.medicineId).filter((id) => !offIds.has(id)));
    for (const m of asked) {
      const names = candidates
        .filter(
          (c) =>
            c.id !== m.id &&
            sellable.has(c.id) &&
            key((c.composition ?? '').trim(), (c.strength ?? '').trim()) ===
              key(m.composition, m.strength),
        )
        .map((c) => c.name);
      if (names.length > 0) result.set(m.id, names.slice(0, 3));
    }
    return result;
  }

  // ------------------------------------------------------------------------------------------ overview

  /** One row per medicine for this branch: sellable, expired and expiring-soon units, earliest expiry. */
  async overview(
    actor: PharmacyActor,
    query: { q?: string; filter?: string; page?: number; pageSize?: number },
  ) {
    const filter = (query.filter ?? 'all') as OverviewFilter;
    if (!C.overviewFilters.includes(filter)) return invalid('filter', 'FILTER_INVALID');
    const q = (query.q ?? '').trim().slice(0, C.searchMaxLength);
    const pageSize = clampSize(query.pageSize);
    const page = clampPage(query.page);
    return this.tenantDb.withTenant(async (tx) => {
      const ctx = await this.ctxOf(tx, actor);
      const soonEnd = new Date(
        Date.parse(`${ctx.today}T00:00:00Z`) + ctx.expiringSoonDays! * 86_400_000,
      );
      const soonDate = iso(soonEnd);
      const search = q
        ? Prisma.sql`AND (m.name ILIKE ${likeOf(q)} OR m.code ILIKE ${likeOf(q)})`
        : Prisma.empty;
      const having = {
        all: Prisma.empty,
        low: Prisma.sql`AND reorder_level > 0 AND sellable_units <= reorder_level`,
        out: Prisma.sql`AND sellable_units = 0`,
        expiring: Prisma.sql`AND expiring_units > 0`,
        expired: Prisma.sql`AND expired_units > 0`,
        negative: Prisma.sql`AND negative_units < 0`,
      }[filter];
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          code: string;
          name: string;
          unit: string | null;
          unitsPerPack: number;
          packsPerBox: number | null;
          packUnit: string | null;
          reorderLevel: number;
          active: boolean;
          sellableUnits: number;
          expiredUnits: number;
          expiringUnits: number;
          negativeUnits: number;
          earliestExpiry: string | null;
          total: number;
        }>
      >`WITH agg AS (
          SELECT m.id, m.code, m.name, m.unit, m.units_per_pack AS "unitsPerPack",
                 m.packs_per_box AS "packsPerBox", m.pack_unit AS "packUnit",
                 m.reorder_level AS reorder_level, m.active,
                 (m.active AND NOT EXISTS (
                    SELECT 1 FROM pharmacy_branch_medicines pb
                     WHERE pb.tenant_id = m.tenant_id AND pb.branch_id = ${actor.branchId}
                       AND pb.medicine_id = m.id AND NOT pb.enabled)) AS shown,
                 coalesce(sum(b.quantity_on_hand) FILTER (WHERE b.expiry_date >= ${ctx.today}::date), 0)::int AS sellable_units,
                 coalesce(sum(b.quantity_on_hand) FILTER (WHERE b.expiry_date < ${ctx.today}::date), 0)::int AS expired_units,
                 coalesce(sum(b.quantity_on_hand) FILTER (WHERE b.expiry_date >= ${ctx.today}::date
                                                           AND b.expiry_date <= ${soonDate}::date), 0)::int AS expiring_units,
                 coalesce(sum(b.quantity_on_hand) FILTER (WHERE b.quantity_on_hand < 0), 0)::int AS negative_units,
                 (min(b.expiry_date) FILTER (WHERE b.quantity_on_hand > 0))::text AS earliest_expiry
            FROM medicines m
            LEFT JOIN pharmacy_stock_batches b
              ON b.tenant_id = m.tenant_id AND b.medicine_id = m.id AND b.branch_id = ${actor.branchId}
           WHERE m.tenant_id = ${actor.tenantId} ${search}
           GROUP BY m.id)
        SELECT id, code, name, unit, "unitsPerPack", "packsPerBox", "packUnit",
               reorder_level AS "reorderLevel", active,
               sellable_units AS "sellableUnits", expired_units AS "expiredUnits",
               expiring_units AS "expiringUnits", negative_units AS "negativeUnits",
               earliest_expiry AS "earliestExpiry",
               (count(*) OVER ())::int AS total
          FROM agg
         WHERE (shown OR sellable_units + expired_units > 0 OR negative_units < 0) ${having}
         ORDER BY name, id
         LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
      return {
        today: ctx.today,
        expiringSoonDays: ctx.expiringSoonDays,
        page,
        pageSize,
        total: rows[0]?.total ?? 0,
        items: rows.map((r) => ({
          medicineId: r.id,
          code: r.code,
          name: r.name,
          unit: r.unit,
          unitsPerPack: r.unitsPerPack,
          packsPerBox: r.packsPerBox,
          packUnit: r.packUnit,
          active: r.active,
          reorderLevel: r.reorderLevel,
          sellableUnits: r.sellableUnits,
          sellable: signedBreakdown(r.sellableUnits, r.unitsPerPack, r.packsPerBox),
          expiredUnits: r.expiredUnits,
          expiringUnits: r.expiringUnits,
          // sales that went out before their goods were entered (sum of the negative batches, 0 or below)
          negativeUnits: r.negativeUnits,
          hasNegative: r.negativeUnits < 0,
          earliestExpiry: r.earliestExpiry,
          belowReorder: r.reorderLevel > 0 && r.sellableUnits <= r.reorderLevel,
          outOfStock: r.sellableUnits === 0,
        })),
      };
    });
  }

  // ------------------------------------------------------------------------------------------ batches

  private batchView(
    b: {
      id: string;
      medicineId: string;
      batchNumber: string;
      expiryDate: Date;
      unitsPerPack: number;
      packsPerBox: number | null;
      costPerPackPaise: number;
      mrpPerPackPaise: number;
      quantityOnHand: number;
      createdAt: Date;
      medicine: { code: string; name: string; unit: string | null; packUnit: string | null };
    },
    ctx: StockCtx,
    cost: boolean,
  ) {
    const expiry = iso(b.expiryDate);
    const status = statusOf(b.quantityOnHand, expiry, ctx.today, ctx.expiringSoonDays!);
    const breakdown: StockBreakdown = signedBreakdown(
      b.quantityOnHand,
      b.unitsPerPack,
      b.packsPerBox,
    );
    return {
      id: b.id,
      medicineId: b.medicineId,
      medicineCode: b.medicine.code,
      medicineName: b.medicine.name,
      unit: b.medicine.unit,
      packUnit: b.medicine.packUnit,
      unitsPerPack: b.unitsPerPack,
      packsPerBox: b.packsPerBox,
      batchNumber: b.batchNumber,
      expiryDate: expiry,
      daysToExpiry: daysToExpiry(expiry, ctx.today),
      quantityUnits: b.quantityOnHand,
      breakdown,
      mrpPerPackPaise: b.mrpPerPackPaise,
      ...(cost ? { costPerPackPaise: b.costPerPackPaise } : {}),
      status,
      expired: status === 'EXPIRED',
      nearExpiry: status === 'EXPIRING_SOON',
      createdAt: b.createdAt,
    };
  }

  async batches(
    actor: PharmacyActor,
    query: {
      q?: string;
      medicineId?: string;
      filter?: string;
      page?: number;
      pageSize?: number;
    },
  ) {
    const filter = (query.filter ?? 'available') as BatchFilter;
    if (!C.batchFilters.includes(filter)) return invalid('filter', 'FILTER_INVALID');
    if (query.medicineId !== undefined && !C.idPattern.test(query.medicineId)) {
      return invalid('medicineId', 'ID_INVALID');
    }
    const q = (query.q ?? '').trim().slice(0, C.searchMaxLength);
    const pageSize = clampSize(query.pageSize);
    const page = clampPage(query.page);
    const cost = await this.canSeeCost(actor);
    return this.tenantDb.withTenant(async (tx) => {
      const ctx = await this.ctxOf(tx, actor);
      const soonDate = iso(
        new Date(Date.parse(`${ctx.today}T00:00:00Z`) + ctx.expiringSoonDays! * 86_400_000),
      );
      const today = new Date(`${ctx.today}T00:00:00Z`);
      const byFilter: Record<BatchFilter, Prisma.PharmacyStockBatchWhereInput> = {
        all: {},
        available: { quantityOnHand: { gt: 0 } },
        empty: { quantityOnHand: 0 },
        expired: { quantityOnHand: { gt: 0 }, expiryDate: { lt: today } },
        expiring: {
          quantityOnHand: { gt: 0 },
          expiryDate: { gte: today, lte: new Date(`${soonDate}T00:00:00Z`) },
        },
      };
      const where: Prisma.PharmacyStockBatchWhereInput = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        ...(query.medicineId ? { medicineId: query.medicineId } : {}),
        ...byFilter[filter],
        ...(q
          ? {
              OR: [
                { batchNumber: { contains: q.toUpperCase() } },
                { medicine: { name: { contains: q, mode: 'insensitive' } } },
                { medicine: { code: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };
      const [total, rows] = await Promise.all([
        tx.pharmacyStockBatch.count({ where }),
        tx.pharmacyStockBatch.findMany({
          where,
          orderBy: [{ expiryDate: 'asc' }, { medicine: { name: 'asc' } }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: { medicine: { select: { code: true, name: true, unit: true, packUnit: true } } },
        }),
      ]);
      return {
        today: ctx.today,
        expiringSoonDays: ctx.expiringSoonDays,
        canSeeCost: cost,
        page,
        pageSize,
        total,
        items: rows.map((b) => this.batchView(b, ctx, cost)),
      };
    });
  }

  async batch(actor: PharmacyActor, id: string) {
    const cost = await this.canSeeCost(actor);
    return this.tenantDb.withTenant(async (tx) => {
      const ctx = await this.ctxOf(tx, actor);
      const b = await tx.pharmacyStockBatch.findFirst({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
        include: { medicine: { select: { code: true, name: true, unit: true, packUnit: true } } },
      });
      if (!b) return notFound();
      const moves = await tx.pharmacyStockMovement.findMany({
        where: { tenantId: actor.tenantId, batchId: b.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: C.historyLimit,
      });
      const users = await tx.user.findMany({
        where: {
          tenantId: actor.tenantId,
          id: { in: [...new Set(moves.map((m) => m.createdBy))] },
        },
        select: { id: true, displayName: true },
      });
      const names = new Map(users.map((u) => [u.id, u.displayName]));
      return {
        ...this.batchView(b, ctx, cost),
        canSeeCost: cost,
        movements: moves.map((m) => ({
          id: m.id,
          type: m.movementType,
          quantityDelta: m.quantityDelta,
          quantityAfter: m.quantityAfter,
          reason: m.reason,
          referenceType: m.referenceType,
          referenceId: m.referenceId,
          receiptId: m.receiptId,
          ...(cost ? { costPerPackPaise: m.costPerPackPaise } : {}),
          createdAt: m.createdAt,
          createdBy: names.get(m.createdBy) ?? null,
        })),
      };
    });
  }

  // ------------------------------------------------------------------------------------------ adjust

  /** A correction of one batch (plus or minus), with a written reason. Shown in the batch history. */
  async adjust(actor: PharmacyActor, id: string, body: unknown, headerKey: string | null) {
    const input = parsed(() => parseAdjust(body));
    const key = headerKey ?? input.idempotencyKey;
    if (!key) return invalid('idempotencyKey', 'KEY_REQUIRED');
    await this.tenantDb.withTenant(async (tx) => {
      const ctx = await this.ctxOf(tx, actor);
      const result = await asHttp(() =>
        this.engine.adjust(tx, ctx, {
          batchId: id,
          delta: input.delta,
          reason: input.reason,
          idempotencyKey: key,
        }),
      );
      if (!result.replay) {
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            action: AUDIT.adjust.action,
            entityType: AUDIT.adjust.entityType,
            entityId: id,
            reason: 'Pharmacy stock corrected',
            metadata: { kind: 'ADJUST', direction: input.delta > 0 ? 'PLUS' : 'MINUS' },
          },
        });
        await this.notices.create(tx, {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          kind: 'STOCK_ADJUSTMENT',
          reference: { type: 'pharmacy_stock_batches', id },
          details: { units: Math.abs(input.delta), plus: input.delta > 0 },
        });
      }
    });
    return this.batch(actor, id);
  }

  // ------------------------------------------------------------------------------------------ receipts

  /** The arithmetic of a receipt as the form shows it, with nothing written. */
  async preview(actor: PharmacyActor, body: unknown) {
    const input = parsed(() => parsePreview(body));
    return this.tenantDb.withTenant(async (tx) => {
      const ctx = await this.ctxOf(tx, actor);
      const ids = [...new Set(input.lines.map((l) => l.medicineId))];
      const medicines = await tx.medicine.findMany({
        where: { tenantId: actor.tenantId, id: { in: ids } },
        select: { id: true, unitsPerPack: true, packsPerBox: true, active: true },
      });
      const byId = new Map(medicines.map((m) => [m.id, m]));
      let totalPaise = 0;
      const lines = [];
      for (const [i, line] of input.lines.entries()) {
        const medicine = byId.get(line.medicineId);
        if (!medicine) return invalid(`lines.${i}.medicineId`, 'MEDICINE_NOT_FOUND');
        let math;
        try {
          math = computeReceiptLine(medicine, line);
        } catch (error) {
          if (error instanceof StockEngineError) {
            throw stockHttpError(
              new StockEngineError(
                error.code,
                `lines.${i}.${error.field ?? 'line'}`,
                error.details,
              ),
            );
          }
          throw error;
        }
        const batchNumber = line.batchNumber.trim().toUpperCase();
        const existing = await tx.pharmacyStockBatch.findFirst({
          where: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            medicineId: medicine.id,
            batchNumber,
          },
          select: { expiryDate: true, mrpPerPackPaise: true },
        });
        totalPaise += math.lineTotalPaise;
        // sales that went out before this delivery was entered (negative batches of the medicine in this branch)
        const owed = await tx.pharmacyStockBatch.aggregate({
          where: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            medicineId: medicine.id,
            quantityOnHand: { lt: 0 },
          },
          _sum: { quantityOnHand: true },
        });
        const negativeUnits = -(owed._sum.quantityOnHand ?? 0);
        const cleared = Math.min(math.quantityUnits, negativeUnits);
        lines.push({
          lineNo: i + 1,
          // units of negative stock this receipt will offset, and what the new batch shows after the save
          negativeUnits,
          negativeCleared: cleared,
          unitsAfterOffset: math.quantityUnits - cleared,
          medicineId: medicine.id,
          unitsPerPack: medicine.unitsPerPack,
          packsPerBox: medicine.packsPerBox,
          expiryDate: line.expiryDate,
          paidUnits: math.paidUnits,
          freeUnits: math.freeUnits,
          quantityUnits: math.quantityUnits,
          breakdown: breakdownUnits(
            math.quantityUnits,
            medicine.unitsPerPack,
            medicine.packsPerBox,
          ),
          lineTotalPaise: math.lineTotalPaise,
          costPerPackPaise: math.costPerPackPaise,
          mrpPerPackPaise: math.mrpPerPackPaise,
          warnings: {
            mrpBelowCost: math.mrpBelowCost,
            medicineInactive: !medicine.active,
            expired: isExpired(line.expiryDate, ctx.today),
            batchExists: !!existing,
            expiryDiffersFromBatch: !!existing && iso(existing.expiryDate) !== line.expiryDate,
            mrpDiffersFromBatch: !!existing && existing.mrpPerPackPaise !== line.mrpPerPackPaise,
          },
        });
      }
      return { today: ctx.today, totalPaise, lines };
    });
  }

  private receiptView(r: ReceiptResult) {
    return {
      replay: r.replay,
      ...r.receipt,
      lines: r.lines,
      ...(r.negativeCleared ? { negativeCleared: r.negativeCleared } : {}),
    };
  }

  async receive(actor: PharmacyActor, body: unknown, headerKey: string | null) {
    const input = parsed(() => parseReceipt(body));
    const key = headerKey ?? input.idempotencyKey;
    if (!key) return invalid('idempotencyKey', 'KEY_REQUIRED');
    const result = await this.tenantDb.withTenant(async (tx) => {
      const ctx = await this.ctxOf(tx, actor);
      const done = await asHttp(() =>
        this.engine.receiveGoods(tx, ctx, {
          supplierId: input.supplierId,
          supplierInvoiceNo: input.supplierInvoiceNo,
          receivedDate: input.receivedDate,
          note: input.note,
          idempotencyKey: key,
          lines: input.lines,
        }),
      );
      if (!done.replay) {
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            action: AUDIT.receipt.action,
            entityType: AUDIT.receipt.entityType,
            entityId: done.receipt.id,
            reason: 'Pharmacy goods received',
            metadata: { kind: 'RECEIPT', lines: done.lines.length },
          },
        });
      }
      return done;
    });
    return this.receiptView(result);
  }

  async receipts(
    actor: PharmacyActor,
    query: { q?: string; supplierId?: string; page?: number; pageSize?: number },
  ) {
    if (query.supplierId !== undefined && !C.idPattern.test(query.supplierId)) {
      return invalid('supplierId', 'ID_INVALID');
    }
    const q = (query.q ?? '').trim().slice(0, C.searchMaxLength);
    const pageSize = clampSize(query.pageSize);
    const page = clampPage(query.page);
    return this.tenantDb.withTenant(async (tx) => {
      const where: Prisma.PharmacyGoodsReceiptWhereInput = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        ...(query.supplierId ? { supplierId: query.supplierId } : {}),
        ...(q ? { supplierInvoiceNo: { contains: q, mode: 'insensitive' } } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.pharmacyGoodsReceipt.count({ where }),
        tx.pharmacyGoodsReceipt.findMany({
          where,
          orderBy: [{ receivedDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: {
            supplier: { select: { code: true, name: true } },
            _count: { select: { lines: true } },
          },
        }),
      ]);
      return {
        page,
        pageSize,
        total,
        items: rows.map((r) => ({
          id: r.id,
          supplierId: r.supplierId,
          supplierCode: r.supplier.code,
          supplierName: r.supplier.name,
          supplierInvoiceNo: r.supplierInvoiceNo,
          receivedDate: iso(r.receivedDate),
          totalPaise: r.totalPaise,
          lineCount: r._count.lines,
          createdAt: r.createdAt,
        })),
      };
    });
  }

  async receipt(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const r = await tx.pharmacyGoodsReceipt.findFirst({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
        include: {
          supplier: { select: { code: true, name: true } },
          lines: {
            orderBy: { lineNo: 'asc' },
            include: { medicine: { select: { code: true, name: true } } },
          },
        },
      });
      if (!r) return notFound();
      return {
        id: r.id,
        supplierId: r.supplierId,
        supplierCode: r.supplier.code,
        supplierName: r.supplier.name,
        supplierInvoiceNo: r.supplierInvoiceNo,
        receivedDate: iso(r.receivedDate),
        note: r.note,
        totalPaise: r.totalPaise,
        createdAt: r.createdAt,
        lines: r.lines.map((l) => ({
          lineNo: l.lineNo,
          medicineId: l.medicineId,
          medicineCode: l.medicine.code,
          medicineName: l.medicine.name,
          batchId: l.batchId,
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
    });
  }
}
