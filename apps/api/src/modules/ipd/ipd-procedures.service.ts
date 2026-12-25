import { HttpException, Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { Prisma } from '../../generated/prisma';
import { AccessService } from '../access/access.service';
import { ACTIVITY_LABEL_PATTERN } from '../activity/activity.config';
import { ActivityService } from '../activity/activity.service';
import { localDate } from '../opd-prices/local-date';
import { PricesService } from '../opd-prices/prices.service';
import type { IpdActor } from './ipd-actor';
import { hospitalZone } from './ipd-bring-up-to-date';
import {
  conflict,
  invalid,
  ipdError,
  IpdErrorCode,
  isUniqueViolation,
  notFound,
} from './ipd-errors';
import { parseProcedureCreate, parseProcedurePrice, parseProcedureUpdate } from './ipd-setup.rules';
import { IPD_AUDIT, IPD_LIMITS, IPD_MODULE, IPD_PERMISSIONS, PROCEDURE_PRICES } from './ipd.config';

type Priced = { amountPaise: number; effectiveFrom: Date };

/** The price in force now and the next one, of prices oldest first. */
function priceView(prices: readonly Priced[], now: Date) {
  const current = prices.filter((p) => p.effectiveFrom <= now).at(-1) ?? null;
  const next = prices.find((p) => p.effectiveFrom > now) ?? null;
  return {
    pricePaise: current?.amountPaise ?? null,
    next: next
      ? { pricePaise: next.amountPaise, effectiveFrom: next.effectiveFrom.toISOString() }
      : null,
  };
}

type LockedItem = {
  code: string;
  name: string;
  kind: string;
  category: string;
  active: boolean;
};

/**
 * Inpatient procedure items (Injection, Dressing, Nebulisation): priced items of their own type, shared by all
 * branches, so only who holds the set-up right in EVERY branch adds, renames, switches, prices or moves one.
 * An item is never deleted and a price is never changed: a new price is a new dated row.
 */
@Injectable()
export class IpdProceduresService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    private readonly prices: PricesService,
    private readonly activity: ActivityService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async everyBranch(): Promise<boolean> {
    const branches = await this.access.hospitalWideBranches(IPD_PERMISSIONS.setupWrite, IPD_MODULE);
    return branches.length > 0;
  }

  private async assertEveryBranch(): Promise<void> {
    if (!(await this.everyBranch())) throw ipdError(403, 'BRANCH_SCOPE_FORBIDDEN');
  }

  async list(actor: IpdActor) {
    const canEdit = await this.everyBranch();
    const now = this.clock.now();
    return this.tenantDb.withTenant(async (tx) => {
      const zone = await hospitalZone(tx, actor.tenantId);
      const rows = await tx.chargeItem.findMany({
        where: { tenantId: actor.tenantId, kind: 'PROCEDURE' },
        include: {
          prices: { orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }] },
          _count: {
            select: { ipdTallyEntries: true, billLines: true, investigationOrders: true },
          },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      return {
        today: localDate(now, zone),
        canEdit,
        items: rows.map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          active: r.active,
          /** A used item keeps its name: the tally shows today's name, the bill the old one. */
          used: r._count.ipdTallyEntries + r._count.billLines + r._count.investigationOrders > 0,
          ...priceView(r.prices, now),
        })),
      };
    });
  }

  async history(actor: IpdActor, id: string) {
    try {
      return await this.prices.history(actor, {
        kind: 'ITEM',
        itemId: id,
        items: PROCEDURE_PRICES,
      });
    } catch (error) {
      // the only refusal of an item history: no such procedure in this hospital
      if (error instanceof HttpException && error.getStatus() === 404) return notFound();
      throw error;
    }
  }

  /** A code in use (by any item, whatever its case) answers 409 CODE_USED. */
  private async write<T>(fn: (tx: TenantTx) => Promise<T>): Promise<T> {
    try {
      return await this.tenantDb.withTenant(fn);
    } catch (error) {
      if (isUniqueViolation(error)) return conflict('CODE_USED');
      throw error;
    }
  }

  private async audit(
    tx: TenantTx,
    actor: IpdActor,
    action: string,
    item: { id: string; code: string },
    metadata: Prisma.InputJsonObject = {},
  ): Promise<void> {
    this.activity.label(item.code);
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        branchId: actor.branchId,
        action,
        entityType: 'charge_item',
        entityId: item.id,
        // the item's code and never its name; an old code of another shape is left out
        entityLabel: ACTIVITY_LABEL_PATTERN.test(item.code) ? item.code : null,
        metadata,
      },
    });
  }

  /** A new price version through the one price writer, with its refusals in the words of this module. */
  private async writePrice(
    tx: TenantTx,
    actor: IpdActor,
    itemId: string,
    input: { pricePaise: number; effectiveFrom: string },
  ) {
    try {
      return await this.prices.changeChargeItemPriceInTx(
        tx,
        itemId,
        { amountPaise: input.pricePaise, effectiveFrom: input.effectiveFrom },
        actor,
        PROCEDURE_PRICES,
      );
    } catch (error) {
      const body =
        error instanceof HttpException
          ? (error.getResponse() as { field?: string; reason?: string })
          : null;
      if (body?.reason === 'ITEM_INACTIVE') return conflict('ITEM_SWITCHED_OFF');
      if (body?.field && body.reason) return invalid(body.field, body.reason);
      throw error;
    }
  }

  async create(actor: IpdActor, body: unknown) {
    await this.assertEveryBranch();
    const input = parseProcedureCreate(body);
    return this.write(async (tx) => {
      const taken = await tx.chargeItem.findFirst({
        where: { tenantId: actor.tenantId, code: { equals: input.code, mode: 'insensitive' } },
        select: { id: true },
      });
      if (taken) return conflict('CODE_USED');
      const item = await tx.chargeItem.create({
        data: {
          tenantId: actor.tenantId,
          code: input.code,
          name: input.name,
          kind: 'PROCEDURE',
        },
      });
      await this.writePrice(tx, actor, item.id, input);
      await this.audit(tx, actor, IPD_AUDIT.procedureCreate, item);
      return { id: item.id };
    });
  }

  /**
   * The item row, locked: a new tally entry, order or bill line of it waits until this change is saved, so what is
   * read after the lock stays true. An item of another hospital is invisible and so not found.
   */
  private async lockItem(tx: TenantTx, actor: IpdActor, id: string): Promise<LockedItem> {
    const rows = await tx.$queryRaw<LockedItem[]>(
      Prisma.sql`SELECT code, name, kind::text AS kind, category::text AS category, active
                   FROM charge_items WHERE tenant_id = ${actor.tenantId} AND id = ${id} FOR UPDATE`,
    );
    return rows[0] ?? notFound();
  }

  private async isUsed(tx: TenantTx, actor: IpdActor, id: string): Promise<boolean> {
    const where = { tenantId: actor.tenantId, chargeItemId: id };
    const [entries, lines, orders] = await Promise.all([
      tx.ipdTallyEntry.count({ where }),
      tx.billLine.count({ where }),
      tx.investigationOrder.count({ where }),
    ]);
    return entries + lines + orders > 0;
  }

  async update(actor: IpdActor, id: string, body: unknown) {
    await this.assertEveryBranch();
    const input = parseProcedureUpdate(body);
    return this.write(async (tx) => {
      const item = await this.lockItem(tx, actor, id);
      if (item.kind !== 'PROCEDURE') return notFound();
      const rename = input.name !== undefined && input.name !== item.name;
      const toggle = input.active !== undefined && input.active !== item.active;
      if (!rename && !toggle) return { id };
      if (rename && (await this.isUsed(tx, actor, id))) return conflict('ITEM_USED');
      await tx.chargeItem.update({ where: { id }, data: input });
      await this.audit(
        tx,
        actor,
        IPD_AUDIT.procedureUpdate,
        { id, code: item.code },
        { changed: [...(rename ? ['name'] : []), ...(toggle ? ['active'] : [])] },
      );
      return { id };
    });
  }

  /** A new price from today or a later date; the same amount again changes nothing. */
  async addPrice(actor: IpdActor, id: string, body: unknown) {
    await this.assertEveryBranch();
    const input = parseProcedurePrice(body);
    return this.write(async (tx) => {
      const item = await this.lockItem(tx, actor, id);
      if (item.kind !== 'PROCEDURE') return notFound();
      // the price writer labels its own line; this one is for the central line when the amount is the same
      this.activity.label(item.code);
      const { changed } = await this.writePrice(tx, actor, id, input);
      return { id, changed };
    });
  }

  /** Lab tests that can be moved, with how many OPD orders still wait for each, in all branches. */
  async movable(actor: IpdActor, typed: string) {
    await this.assertEveryBranch();
    const q = typed.trim().slice(0, IPD_LIMITS.searchMax);
    const now = this.clock.now();
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await tx.chargeItem.findMany({
        where: {
          tenantId: actor.tenantId,
          kind: 'INVESTIGATION',
          category: 'LAB',
          ...(q
            ? {
                OR: [
                  { name: { contains: q, mode: 'insensitive' } },
                  { code: { contains: q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: { prices: { orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }] } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: IPD_LIMITS.movableShown,
      });
      const waiting = await tx.investigationOrder.groupBy({
        by: ['chargeItemId'],
        where: {
          tenantId: actor.tenantId,
          status: 'ORDERED',
          chargeItemId: { in: rows.map((r) => r.id) },
        },
        _count: { _all: true },
      });
      const byItem = new Map(waiting.map((w) => [w.chargeItemId, w._count._all]));
      // a test waiting on an inpatient file counts too
      const inpatient = await tx.ipdOrder.groupBy({
        by: ['chargeItemId'],
        where: {
          tenantId: actor.tenantId,
          status: 'ORDERED',
          chargeItemId: { in: rows.map((r) => r.id) },
        },
        _count: { _all: true },
      });
      for (const w of inpatient) {
        byItem.set(w.chargeItemId, (byItem.get(w.chargeItemId) ?? 0) + w._count._all);
      }
      return {
        items: rows.map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          active: r.active,
          pricePaise: priceView(r.prices, now).pricePaise,
          waitingOrders: byItem.get(r.id) ?? 0,
        })),
      };
    });
  }

  /**
   * Makes a lab test a procedure: the same item, code and prices. OPD can never order it again and it cannot be
   * moved back. Refused while any branch has an OPD order waiting for it (billing that order would fail).
   */
  async move(actor: IpdActor, id: string) {
    await this.assertEveryBranch();
    return this.write(async (tx) => {
      const item = await this.lockItem(tx, actor, id);
      // sent twice: it is a procedure already
      if (item.kind === 'PROCEDURE') return { id };
      if (item.kind !== 'INVESTIGATION' || item.category !== 'LAB') return conflict('NOT_MOVABLE');
      // read under the lock: an order being written has either finished or waits
      const where = { tenantId: actor.tenantId, chargeItemId: id, status: 'ORDERED' } as const;
      const waiting =
        (await tx.investigationOrder.count({ where })) + (await tx.ipdOrder.count({ where }));
      if (waiting > 0) {
        throw ipdError(409, IpdErrorCode.CONFLICT, { reason: 'ORDERS_WAITING', waiting });
      }
      await tx.chargeItem.update({ where: { id }, data: { kind: 'PROCEDURE' } });
      await this.audit(tx, actor, IPD_AUDIT.procedureMove, { id, code: item.code });
      return { id };
    });
  }
}
