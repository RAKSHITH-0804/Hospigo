import { Injectable } from '@nestjs/common';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import {
  PharmacyErrorCode,
  conflict,
  invalid,
  notFound,
  parsed,
  pharmacyError,
} from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { BillingRuleError, objectOf, text } from './pharmacy-billing-profile.rules';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';

const PAGE = 25;
export const SHIFT_AUDIT = {
  counter: { action: 'PHARMACY_COUNTER_CHANGE', entityType: 'pharmacy_counters' },
  open: { action: 'PHARMACY_SHIFT_OPEN', entityType: 'pharmacy_shifts' },
  close: { action: 'PHARMACY_SHIFT_CLOSE', entityType: 'pharmacy_shifts' },
} as const;

const money = (v: unknown, field: string): number => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 10_000_000_000)
    throw new BillingRuleError(field, 'MONEY_INVALID');
  return v;
};
const idOf = (v: unknown, field: string): string => {
  if (typeof v !== 'string' || !C.idPattern.test(v))
    throw new BillingRuleError(field, 'ID_INVALID');
  return v;
};

/** Pharmacy Part 15: counters and shifts, with the expected amount per payment mode and the close with counted cash. */
@Injectable()
export class PharmacyShiftsService {
  constructor(private readonly tenantDb: TenantDb) {}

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

  // ------------------------------------------------------------------------------------ counters

  async createCounter(actor: PharmacyActor, body: unknown) {
    const name = parsed(() => {
      const r = objectOf(body, ['name']);
      const t = text(r.name, 'name', 40);
      if (t === '') throw new BillingRuleError('name', 'NAME_REQUIRED');
      return t;
    });
    return this.tenantDb.withTenant(async (tx) => {
      if (
        await tx.pharmacyCounter.findFirst({
          where: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            name: { equals: name, mode: 'insensitive' },
          },
          select: { id: true },
        })
      ) {
        return conflict('COUNTER_EXISTS');
      }
      const c = await tx.pharmacyCounter.create({
        data: { tenantId: actor.tenantId, branchId: actor.branchId, name },
      });
      await this.audit(tx, actor, SHIFT_AUDIT.counter, c.id, 'Pharmacy counter added', {
        active: true,
      });
      return { id: c.id, name: c.name, active: c.active };
    });
  }

  async patchCounter(actor: PharmacyActor, id: string, body: unknown) {
    const patch = parsed(() => {
      const r = objectOf(body, ['name', 'active']);
      const out: { name?: string; active?: boolean } = {};
      if ('name' in r) {
        out.name = text(r.name, 'name', 40);
        if (out.name === '') throw new BillingRuleError('name', 'NAME_REQUIRED');
      }
      if ('active' in r) {
        if (typeof r.active !== 'boolean') throw new BillingRuleError('active', 'BOOLEAN_INVALID');
        out.active = r.active;
      }
      if (Object.keys(out).length === 0) throw new BillingRuleError('body', 'NOTHING_TO_CHANGE');
      return out;
    });
    return this.tenantDb.withTenant(async (tx) => {
      const c = await tx.pharmacyCounter.findFirst({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, id },
      });
      if (!c) return notFound();
      if (patch.name && patch.name.toLowerCase() !== c.name.toLowerCase()) {
        if (
          await tx.pharmacyCounter.findFirst({
            where: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              name: { equals: patch.name, mode: 'insensitive' },
            },
            select: { id: true },
          })
        )
          return conflict('COUNTER_EXISTS');
      }
      const row = await tx.pharmacyCounter.update({ where: { id }, data: patch });
      await this.audit(tx, actor, SHIFT_AUDIT.counter, id, 'Pharmacy counter changed', {
        fields: Object.keys(patch).join(','),
      });
      return { id: row.id, name: row.name, active: row.active };
    });
  }

  async counters(actor: PharmacyActor) {
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await tx.pharmacyCounter.findMany({
        where: { tenantId: actor.tenantId, branchId: actor.branchId },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      const open = await tx.pharmacyShift.findMany({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, status: 'OPEN' },
        select: { counterId: true },
      });
      return {
        items: rows.map((c) => ({
          id: c.id,
          name: c.name,
          active: c.active,
          busy: open.some((o) => o.counterId === c.id),
        })),
      };
    });
  }

  // ------------------------------------------------------------------------------------ shifts

  /** Payments taken less refunds paid in the shift, per payment mode (what the drawer should hold, float aside). */
  private async expectedOf(tx: TenantTx, tenantId: string, shiftId: string) {
    const rows = await tx.$queryRaw<Array<{ modeId: string; expected: bigint }>>`
      SELECT mode_id AS "modeId", sum(amount) AS expected FROM (
        SELECT payment_mode_id AS mode_id, amount_paise AS amount FROM pharmacy_sale_payments
         WHERE tenant_id = ${tenantId} AND shift_id = ${shiftId}
        UNION ALL
        SELECT payment_mode_id, -amount_paise FROM pharmacy_return_refunds
         WHERE tenant_id = ${tenantId} AND shift_id = ${shiftId}) x
      GROUP BY mode_id`;
    return new Map(rows.map((r) => [r.modeId, Number(r.expected)]));
  }

  private async view(tx: TenantTx, tenantId: string, id: string) {
    const s = await tx.pharmacyShift.findFirstOrThrow({ where: { tenantId, id } });
    const [counter, user, counts, modes] = await Promise.all([
      tx.pharmacyCounter.findFirst({
        where: { tenantId, id: s.counterId },
        select: { name: true },
      }),
      tx.user.findFirst({ where: { tenantId, id: s.userId }, select: { displayName: true } }),
      tx.pharmacyShiftCount.findMany({ where: { tenantId, shiftId: id } }),
      tx.paymentMode.findMany({
        where: { tenantId },
        select: { id: true, name: true, code: true },
      }),
    ]);
    const modeName = (m: string) => modes.find((x) => x.id === m)?.name ?? null;
    const live = s.status === 'OPEN' ? await this.expectedOf(tx, tenantId, id) : null;
    const [sales, taken] = await Promise.all([
      tx.pharmacySale.aggregate({
        where: { tenantId, shiftId: id },
        _count: true,
        _sum: { totalPaise: true },
      }),
      tx.pharmacySalePayment.aggregate({
        where: { tenantId, shiftId: id },
        _sum: { amountPaise: true },
      }),
    ]);
    return {
      id: s.id,
      counterId: s.counterId,
      counterName: counter?.name ?? null,
      userId: s.userId,
      userName: user?.displayName ?? null,
      status: s.status,
      openingFloatPaise: s.openingFloatPaise,
      openedAt: s.openedAt.toISOString(),
      closedAt: s.closedAt?.toISOString() ?? null,
      differenceReason: s.differenceReason,
      billCount: sales._count,
      billedPaise: sales._sum.totalPaise ?? 0,
      collectedPaise: taken._sum.amountPaise ?? 0,
      counts: counts.map((c) => ({
        paymentModeId: c.paymentModeId,
        modeName: modeName(c.paymentModeId),
        expectedPaise: c.expectedPaise,
        countedPaise: c.countedPaise,
        differencePaise: c.differencePaise,
      })),
      expectedNow: live
        ? [...live].map(([modeId, expectedPaise]) => ({
            paymentModeId: modeId,
            modeName: modeName(modeId),
            expectedPaise,
          }))
        : null,
    };
  }

  async open(actor: PharmacyActor, body: unknown) {
    const input = parsed(() => {
      const r = objectOf(body, ['counterId', 'openingFloatPaise']);
      return {
        counterId: idOf(r.counterId, 'counterId'),
        floatPaise:
          r.openingFloatPaise === undefined ? 0 : money(r.openingFloatPaise, 'openingFloatPaise'),
      };
    });
    return this.tenantDb.withTenant(async (tx) => {
      const counter = await tx.pharmacyCounter.findFirst({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, id: input.counterId },
      });
      if (!counter) return notFound();
      if (!counter.active) return conflict('COUNTER_INACTIVE');
      if (
        await tx.pharmacyShift.findFirst({
          where: { tenantId: actor.tenantId, userId: actor.userId, status: 'OPEN' },
          select: { id: true },
        })
      )
        return conflict('SHIFT_ALREADY_OPEN');
      if (
        await tx.pharmacyShift.findFirst({
          where: { tenantId: actor.tenantId, counterId: counter.id, status: 'OPEN' },
          select: { id: true },
        })
      )
        return conflict('COUNTER_BUSY');
      const s = await tx.pharmacyShift.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          counterId: counter.id,
          userId: actor.userId,
          openingFloatPaise: input.floatPaise,
        },
      });
      await this.audit(tx, actor, SHIFT_AUDIT.open, s.id, 'Pharmacy shift opened', {
        floatPaise: input.floatPaise,
      });
      return this.view(tx, actor.tenantId, s.id);
    });
  }

  async current(actor: PharmacyActor) {
    return this.tenantDb.withTenant(async (tx) => {
      const s = await tx.pharmacyShift.findFirst({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          userId: actor.userId,
          status: 'OPEN',
        },
        select: { id: true },
      });
      return s ? this.view(tx, actor.tenantId, s.id) : { id: null };
    });
  }

  /**
   * Close a shift: counted money per mode against what was expected. A difference needs a reason. Every mode with money
   * moved in the shift needs a count (zero is a count). Only the person of the shift, or someone with pharmacy.shift.review.
   */
  async close(actor: PharmacyActor, id: string, body: unknown, mayReview: boolean) {
    const input = parsed(() => {
      const r = objectOf(body, ['counts', 'differenceReason']);
      if (!Array.isArray(r.counts) || r.counts.length > 12)
        throw new BillingRuleError('counts', 'COUNTS_INVALID');
      const counts = r.counts.map((raw, i) => {
        const c = objectOf(raw, ['paymentModeId', 'countedPaise']);
        return {
          paymentModeId: idOf(c.paymentModeId, `counts.${i}.paymentModeId`),
          countedPaise: money(c.countedPaise, `counts.${i}.countedPaise`),
        };
      });
      if (new Set(counts.map((c) => c.paymentModeId)).size !== counts.length)
        throw new BillingRuleError('counts', 'PAYMENT_MODE_DUPLICATE');
      const reason =
        r.differenceReason === undefined || r.differenceReason === null
          ? null
          : text(r.differenceReason, 'differenceReason', 300);
      return { counts, reason: reason === '' ? null : reason };
    });
    return this.tenantDb.withTenant(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; user_id: string; status: string }>>`
        SELECT id, user_id, status FROM pharmacy_shifts
         WHERE tenant_id = ${actor.tenantId} AND branch_id = ${actor.branchId} AND id = ${id} FOR UPDATE`;
      const s = locked[0];
      if (!s) return notFound();
      if (s.user_id !== actor.userId && !mayReview) return notFound();
      if (s.status !== 'OPEN') return conflict('SHIFT_ALREADY_CLOSED');
      const expected = await this.expectedOf(tx, actor.tenantId, id);
      const modes = await tx.paymentMode.findMany({
        where: { tenantId: actor.tenantId, id: { in: input.counts.map((c) => c.paymentModeId) } },
        select: { id: true },
      });
      if (modes.length !== input.counts.length) return invalid('counts', 'PAYMENT_MODE_INVALID');
      for (const [modeId, e] of expected) {
        if (e !== 0 && !input.counts.some((c) => c.paymentModeId === modeId)) {
          throw pharmacyError(400, PharmacyErrorCode.INVALID, {
            field: 'counts',
            reason: 'COUNT_MISSING',
            paymentModeId: modeId,
          });
        }
      }
      const rows = input.counts.map((c) => ({
        ...c,
        expectedPaise: expected.get(c.paymentModeId) ?? 0,
      }));
      const hasDifference = rows.some((r) => r.countedPaise !== r.expectedPaise);
      if (hasDifference && !input.reason)
        return invalid('differenceReason', 'DIFFERENCE_REASON_REQUIRED');
      for (const r of rows) {
        await tx.pharmacyShiftCount.create({
          data: {
            tenantId: actor.tenantId,
            shiftId: id,
            paymentModeId: r.paymentModeId,
            expectedPaise: r.expectedPaise,
            countedPaise: r.countedPaise,
            differencePaise: r.countedPaise - r.expectedPaise,
          },
        });
      }
      await tx.pharmacyShift.update({
        where: { id },
        data: {
          status: 'CLOSED',
          closedAt: new Date(),
          closedBy: actor.userId,
          differenceReason: hasDifference ? input.reason : null,
        },
      });
      await this.audit(tx, actor, SHIFT_AUDIT.close, id, 'Pharmacy shift closed', {
        modes: rows.length,
        difference: hasDifference,
        differencePaise: rows.reduce((n, r) => n + (r.countedPaise - r.expectedPaise), 0),
        byReviewer: s.user_id !== actor.userId,
      });
      return this.view(tx, actor.tenantId, id);
    });
  }

  async get(actor: PharmacyActor, id: string, mayReview: boolean) {
    return this.tenantDb.withTenant(async (tx) => {
      const s = await tx.pharmacyShift.findFirst({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, id },
        select: { userId: true },
      });
      if (!s || (s.userId !== actor.userId && !mayReview)) return notFound();
      return this.view(tx, actor.tenantId, id);
    });
  }

  async list(
    actor: PharmacyActor,
    mayReview: boolean,
    q: { status?: string; userId?: string; page: number },
  ) {
    return this.tenantDb.withTenant(async (tx) => {
      const where = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        ...(mayReview ? {} : { userId: actor.userId }),
        ...(q.status === 'OPEN' || q.status === 'CLOSED' ? { status: q.status } : {}),
        ...(mayReview && q.userId && C.idPattern.test(q.userId) ? { userId: q.userId } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.pharmacyShift.count({ where }),
        tx.pharmacyShift.findMany({
          where,
          orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
          skip: (q.page - 1) * PAGE,
          take: PAGE,
        }),
      ]);
      const counts = await tx.pharmacyShiftCount.groupBy({
        by: ['shiftId'],
        where: { tenantId: actor.tenantId, shiftId: { in: rows.map((r) => r.id) } },
        _sum: { differencePaise: true },
      });
      const users = await tx.user.findMany({
        where: { tenantId: actor.tenantId, id: { in: rows.map((r) => r.userId) } },
        select: { id: true, displayName: true },
      });
      const counters = await tx.pharmacyCounter.findMany({
        where: { tenantId: actor.tenantId, id: { in: rows.map((r) => r.counterId) } },
        select: { id: true, name: true },
      });
      return {
        page: q.page,
        pageSize: PAGE,
        total,
        items: rows.map((r) => ({
          id: r.id,
          status: r.status,
          openedAt: r.openedAt.toISOString(),
          closedAt: r.closedAt?.toISOString() ?? null,
          userName: users.find((u) => u.id === r.userId)?.displayName ?? null,
          counterName: counters.find((c) => c.id === r.counterId)?.name ?? null,
          differencePaise: counts.find((c) => c.shiftId === r.id)?._sum.differencePaise ?? null,
        })),
      };
    });
  }
}
