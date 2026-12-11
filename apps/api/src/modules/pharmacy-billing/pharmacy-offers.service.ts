import { Injectable } from '@nestjs/common';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { conflict, invalid, notFound, parsed } from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { BillingRuleError, objectOf, optionalText, text } from './pharmacy-billing-profile.rules';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';

const PAGE = 25;
export const OFFER_AUDIT = {
  offer: { action: 'PHARMACY_OFFER_CHANGE', entityType: 'pharmacy_offers' },
} as const;

type OfferInput = {
  name: string;
  kind: 'PERCENT' | 'AMOUNT';
  value: number;
  validFrom: Date;
  validTo: Date;
  appliesTo: 'ALL' | 'ITEMS' | 'CATEGORIES';
  medicineIds: string[];
  categories: string[];
  mode: 'AUTO' | 'COUPON';
  couponCode: string | null;
  maxUses: number | null;
  maxPerCustomer: number | null;
  minBillPaise: number | null;
  active: boolean;
};

const whole = (v: unknown, field: string, min: number, max: number): number => {
  if (typeof v !== 'number' || !Number.isInteger(v))
    throw new BillingRuleError(field, 'NUMBER_INVALID');
  if (v < min || v > max) throw new BillingRuleError(field, 'OUT_OF_RANGE');
  return v;
};
const optionalWhole = (v: unknown, field: string, min: number, max: number) =>
  v === undefined || v === null ? null : whole(v, field, min, max);
const moment = (v: unknown, field: string): Date => {
  const d = typeof v === 'string' ? new Date(v) : new Date(NaN);
  if (typeof v !== 'string' || Number.isNaN(d.getTime()) || !/^\d{4}-\d{2}-\d{2}T/.test(v)) {
    throw new BillingRuleError(field, 'DATETIME_INVALID');
  }
  return d;
};

const KNOWN = [
  'name',
  'kind',
  'value',
  'validFrom',
  'validTo',
  'appliesTo',
  'medicineIds',
  'categories',
  'mode',
  'couponCode',
  'maxUses',
  'maxPerCustomer',
  'minBillPaise',
  'active',
] as const;

function parseOffer(body: unknown): OfferInput {
  const r = objectOf(body, KNOWN);
  const name = text(r.name, 'name', 80);
  if (name === '') throw new BillingRuleError('name', 'NAME_REQUIRED');
  if (r.kind !== 'PERCENT' && r.kind !== 'AMOUNT')
    throw new BillingRuleError('kind', 'KIND_INVALID');
  const value =
    r.kind === 'PERCENT'
      ? whole(r.value, 'value', 1, 10_000)
      : whole(r.value, 'value', 1, 100_000_000);
  const validFrom = moment(r.validFrom, 'validFrom');
  const validTo = moment(r.validTo, 'validTo');
  if (validTo <= validFrom) throw new BillingRuleError('validTo', 'DATES_ORDER');
  const appliesTo = r.appliesTo === undefined ? 'ALL' : r.appliesTo;
  if (appliesTo !== 'ALL' && appliesTo !== 'ITEMS' && appliesTo !== 'CATEGORIES')
    throw new BillingRuleError('appliesTo', 'APPLIES_INVALID');
  const list = (
    v: unknown,
    field: string,
    max: number,
    each: (x: unknown, f: string) => string,
  ): string[] => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.length > max) throw new BillingRuleError(field, 'LIST_INVALID');
    return [...new Set(v.map((x, i) => each(x, `${field}.${i}`)))];
  };
  const medicineIds = list(r.medicineIds, 'medicineIds', 200, (x, f) => {
    if (typeof x !== 'string' || !C.idPattern.test(x)) throw new BillingRuleError(f, 'ID_INVALID');
    return x;
  });
  const categories = list(r.categories, 'categories', 50, (x, f) => {
    const t = text(x, f, 40);
    if (t === '') throw new BillingRuleError(f, 'TEXT_INVALID');
    return t;
  });
  if (appliesTo === 'ITEMS' && medicineIds.length === 0)
    throw new BillingRuleError('medicineIds', 'TARGETS_REQUIRED');
  if (appliesTo === 'CATEGORIES' && categories.length === 0)
    throw new BillingRuleError('categories', 'TARGETS_REQUIRED');
  if (appliesTo !== 'ITEMS' && medicineIds.length > 0)
    throw new BillingRuleError('medicineIds', 'NOT_FOR_APPLIES');
  if (appliesTo !== 'CATEGORIES' && categories.length > 0)
    throw new BillingRuleError('categories', 'NOT_FOR_APPLIES');
  const mode = r.mode === undefined ? 'AUTO' : r.mode;
  if (mode !== 'AUTO' && mode !== 'COUPON') throw new BillingRuleError('mode', 'MODE_INVALID');
  let couponCode: string | null = null;
  if (mode === 'COUPON') {
    const raw = optionalText(r.couponCode ?? null, 'couponCode', 30);
    if (raw === null || !/^[A-Za-z0-9_-]{3,30}$/.test(raw))
      throw new BillingRuleError('couponCode', 'COUPON_INVALID');
    couponCode = raw.toUpperCase();
  } else if (r.couponCode !== undefined && r.couponCode !== null)
    throw new BillingRuleError('couponCode', 'NOT_FOR_MODE');
  const active = r.active === undefined ? true : r.active;
  if (typeof active !== 'boolean') throw new BillingRuleError('active', 'BOOLEAN_INVALID');
  return {
    name,
    kind: r.kind,
    value,
    validFrom,
    validTo,
    appliesTo,
    medicineIds,
    categories,
    mode,
    couponCode,
    maxUses: optionalWhole(r.maxUses, 'maxUses', 1, 10_000_000),
    maxPerCustomer: optionalWhole(r.maxPerCustomer, 'maxPerCustomer', 1, 10_000),
    minBillPaise: optionalWhole(r.minBillPaise, 'minBillPaise', 0, 100_000_000),
    active,
  };
}

/** Pharmacy Part 13: the offers of the pharmacy (create, change, switch off; never deleted). Needs pharmacy.offers.manage. */
@Injectable()
export class PharmacyOffersService {
  constructor(private readonly tenantDb: TenantDb) {}

  private async view(tx: TenantTx, tenantId: string, id: string) {
    const o = await tx.pharmacyOffer.findFirstOrThrow({ where: { tenantId, id } });
    const targets = await tx.pharmacyOfferTarget.findMany({ where: { tenantId, offerId: id } });
    const [uses, discount] = await Promise.all([
      tx.pharmacyOfferRedemption.count({ where: { tenantId, offerId: id } }),
      tx.pharmacyOfferRedemption.aggregate({
        where: { tenantId, offerId: id },
        _sum: { discountPaise: true },
      }),
    ]);
    return {
      id: o.id,
      name: o.name,
      kind: o.kind,
      value: o.value,
      validFrom: o.validFrom.toISOString(),
      validTo: o.validTo.toISOString(),
      appliesTo: o.appliesTo,
      mode: o.mode,
      couponCode: o.couponCode,
      maxUses: o.maxUses,
      maxPerCustomer: o.maxPerCustomer,
      minBillPaise: o.minBillPaise,
      active: o.active,
      medicineIds: targets.filter((t) => t.medicineId).map((t) => t.medicineId!),
      categories: targets.filter((t) => t.category).map((t) => t.category!),
      uses,
      discountGivenPaise: discount._sum.discountPaise ?? 0,
    };
  }

  private async write(tx: TenantTx, actor: PharmacyActor, id: string, input: OfferInput) {
    if (input.medicineIds.length > 0) {
      const found = await tx.medicine.count({
        where: { tenantId: actor.tenantId, id: { in: input.medicineIds } },
      });
      if (found !== input.medicineIds.length) return invalid('medicineIds', 'IDS_UNKNOWN');
    }
    await tx.pharmacyOfferTarget.deleteMany({ where: { tenantId: actor.tenantId, offerId: id } });
    for (const medicineId of input.medicineIds) {
      await tx.pharmacyOfferTarget.create({
        data: { tenantId: actor.tenantId, offerId: id, medicineId },
      });
    }
    for (const category of input.categories) {
      await tx.pharmacyOfferTarget.create({
        data: { tenantId: actor.tenantId, offerId: id, category },
      });
    }
  }

  async create(actor: PharmacyActor, body: unknown) {
    const input = parsed(() => parseOffer(body));
    return this.tenantDb.withTenant(async (tx) => {
      if (
        input.couponCode &&
        (await tx.pharmacyOffer.findFirst({
          where: { tenantId: actor.tenantId, couponCode: input.couponCode },
          select: { id: true },
        }))
      ) {
        return conflict('COUPON_EXISTS');
      }
      const { medicineIds: _m, categories: _c, ...row } = input;
      const o = await tx.pharmacyOffer.create({
        data: { ...row, tenantId: actor.tenantId, createdBy: actor.userId },
      });
      await this.write(tx, actor, o.id, input);
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: OFFER_AUDIT.offer.action,
          entityType: OFFER_AUDIT.offer.entityType,
          entityId: o.id,
          reason: 'Pharmacy offer created',
          metadata: { kind: o.kind, mode: o.mode },
        },
      });
      return this.view(tx, actor.tenantId, o.id);
    });
  }

  /** Replace an offer. Once it has been used only its name, dates, limits and on/off may change. */
  async update(actor: PharmacyActor, id: string, body: unknown) {
    const input = parsed(() => parseOffer(body));
    return this.tenantDb.withTenant(async (tx) => {
      const current = await tx.pharmacyOffer.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!current) return notFound();
      const used =
        (await tx.pharmacyOfferRedemption.count({
          where: { tenantId: actor.tenantId, offerId: id },
        })) > 0;
      const before = await this.view(tx, actor.tenantId, id);
      if (used) {
        const same =
          before.kind === input.kind &&
          before.value === input.value &&
          before.appliesTo === input.appliesTo &&
          before.mode === input.mode &&
          before.couponCode === input.couponCode &&
          JSON.stringify([...before.medicineIds].sort()) ===
            JSON.stringify([...input.medicineIds].sort()) &&
          JSON.stringify([...before.categories].map((c) => c.toLowerCase()).sort()) ===
            JSON.stringify([...input.categories].map((c) => c.toLowerCase()).sort());
        if (!same) return conflict('OFFER_IN_USE');
      }
      if (input.couponCode && input.couponCode !== current.couponCode) {
        if (
          await tx.pharmacyOffer.findFirst({
            where: { tenantId: actor.tenantId, couponCode: input.couponCode },
            select: { id: true },
          })
        )
          return conflict('COUPON_EXISTS');
      }
      const { medicineIds: _m, categories: _c, ...row } = input;
      await tx.pharmacyOffer.update({ where: { id }, data: row });
      if (!used) await this.write(tx, actor, id, input);
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: OFFER_AUDIT.offer.action,
          entityType: OFFER_AUDIT.offer.entityType,
          entityId: id,
          reason: 'Pharmacy offer changed',
          metadata: { active: input.active, used },
        },
      });
      return this.view(tx, actor.tenantId, id);
    });
  }

  async get(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      if (
        !(await tx.pharmacyOffer.findFirst({
          where: { tenantId: actor.tenantId, id },
          select: { id: true },
        }))
      )
        return notFound();
      return this.view(tx, actor.tenantId, id);
    });
  }

  async list(actor: PharmacyActor, q: { active?: string; page: number }) {
    return this.tenantDb.withTenant(async (tx) => {
      const where = {
        tenantId: actor.tenantId,
        ...(q.active === 'yes' ? { active: true } : q.active === 'no' ? { active: false } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.pharmacyOffer.count({ where }),
        tx.pharmacyOffer.findMany({
          where,
          orderBy: [{ validTo: 'desc' }, { id: 'asc' }],
          skip: (q.page - 1) * PAGE,
          take: PAGE,
        }),
      ]);
      return {
        page: q.page,
        pageSize: PAGE,
        total,
        items: rows.map((o) => ({
          id: o.id,
          name: o.name,
          kind: o.kind,
          value: o.value,
          mode: o.mode,
          couponCode: o.couponCode,
          validFrom: o.validFrom.toISOString(),
          validTo: o.validTo.toISOString(),
          active: o.active,
        })),
      };
    });
  }
}
