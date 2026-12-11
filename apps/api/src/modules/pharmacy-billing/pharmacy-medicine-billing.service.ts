import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb } from '../../database/tenant-db';
import { Prisma } from '../../generated/prisma';
import { hospitalToday, hospitalZone } from '../pharmacy-stock/engine/stock-time';
import { invalid, parsed } from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';
import { BillingRuleError, objectOf } from './pharmacy-billing-profile.rules';

const likeOf = (q: string): string => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const PAGE = 25;

export const MEDICINE_BILLING_AUDIT = {
  gstBulk: { action: 'PHARMACY_GST_BULK', entityType: 'medicines' },
} as const;

function parseBulk(body: unknown): { medicineIds: string[]; gstRateBp: number } {
  const r = objectOf(body, ['medicineIds', 'gstRateBp']);
  if (
    !Array.isArray(r.medicineIds) ||
    r.medicineIds.length === 0 ||
    r.medicineIds.length > C.bulkMax
  ) {
    throw new BillingRuleError('medicineIds', 'IDS_INVALID');
  }
  const ids = new Set<string>();
  for (const id of r.medicineIds) {
    if (typeof id !== 'string' || !C.idPattern.test(id)) {
      throw new BillingRuleError('medicineIds', 'IDS_INVALID');
    }
    ids.add(id);
  }
  const bp = r.gstRateBp;
  if (typeof bp !== 'number' || !Number.isInteger(bp) || bp < 0 || bp > 10_000) {
    throw new BillingRuleError('gstRateBp', 'GST_INVALID');
  }
  return { medicineIds: [...ids], gstRateBp: bp };
}

/** Pharmacy Part 9: set GST for many medicines at once, and the alert lists (low stock, near expiry, missing GST). */
@Injectable()
export class PharmacyMedicineBillingService {
  constructor(
    private readonly tenantDb: TenantDb,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** One GST rate for a chosen set of medicines (0 is a real 0%). Audited with the count, never the names. */
  async bulkGst(actor: PharmacyActor, body: unknown) {
    const input = parsed(() => parseBulk(body));
    return this.tenantDb.withTenant(async (tx) => {
      const found = await tx.medicine.findMany({
        where: { tenantId: actor.tenantId, id: { in: input.medicineIds } },
        select: { id: true },
      });
      if (found.length !== input.medicineIds.length) return invalid('medicineIds', 'IDS_UNKNOWN');
      const res = await tx.medicine.updateMany({
        where: { tenantId: actor.tenantId, id: { in: input.medicineIds } },
        data: { gstRateBp: input.gstRateBp },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: MEDICINE_BILLING_AUDIT.gstBulk.action,
          entityType: MEDICINE_BILLING_AUDIT.gstBulk.entityType,
          reason: 'GST rate set for several medicines',
          metadata: { count: res.count, gstRateBp: input.gstRateBp },
        },
      });
      return { updated: res.count };
    });
  }

  /** Active medicines without a GST rate (the counter refuses to sell them). */
  async missingGst(actor: PharmacyActor, q: string | undefined, page: number) {
    return this.tenantDb.withTenant(async (tx) => {
      const search = q
        ? Prisma.sql`AND (name ILIKE ${likeOf(q.slice(0, 60))} OR code ILIKE ${likeOf(q.slice(0, 60))})`
        : Prisma.empty;
      const rows = await tx.$queryRaw<
        Array<{ id: string; code: string; name: string; hsnCode: string | null; total: number }>
      >`SELECT id, code, name, hsn_code AS "hsnCode", (count(*) OVER ())::int AS total
          FROM medicines
         WHERE tenant_id = ${actor.tenantId} AND active AND gst_rate_bp IS NULL ${search}
         ORDER BY name, id
         LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`;
      return {
        page,
        pageSize: PAGE,
        total: rows[0]?.total ?? 0,
        items: rows.map(({ total: _t, ...r }) => r),
      };
    });
  }

  /** Medicines of this branch at or below their reorder level (only medicines that have a level above 0). */
  async lowStock(actor: PharmacyActor, page: number) {
    return this.tenantDb.withTenant(async (tx) => {
      const today = hospitalToday(this.clock.now(), await hospitalZone(tx, actor.tenantId));
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          code: string;
          name: string;
          reorderLevel: number;
          sellableUnits: number;
          total: number;
        }>
      >`WITH agg AS (
          SELECT m.id, m.code, m.name, m.reorder_level AS "reorderLevel",
                 coalesce(sum(b.quantity_on_hand) FILTER (WHERE b.expiry_date >= ${today}::date), 0)::int AS "sellableUnits"
            FROM medicines m
            LEFT JOIN pharmacy_stock_batches b
              ON b.tenant_id = m.tenant_id AND b.medicine_id = m.id AND b.branch_id = ${actor.branchId}
           WHERE m.tenant_id = ${actor.tenantId} AND m.active AND m.reorder_level > 0
             AND NOT EXISTS (SELECT 1 FROM pharmacy_branch_medicines pb
                              WHERE pb.tenant_id = m.tenant_id AND pb.branch_id = ${actor.branchId}
                                AND pb.medicine_id = m.id AND NOT pb.enabled)
           GROUP BY m.id)
        SELECT *, (count(*) OVER ())::int AS total FROM agg
         WHERE "sellableUnits" <= "reorderLevel"
         ORDER BY ("sellableUnits"::float / "reorderLevel"), name, id
         LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`;
      return {
        today,
        page,
        pageSize: PAGE,
        total: rows[0]?.total ?? 0,
        items: rows.map(({ total: _t, ...r }) => r),
      };
    });
  }

  /** Batches with stock that expire within the "expiring soon" days of the hospital (expired ones come first). */
  async nearExpiry(actor: PharmacyActor, page: number) {
    return this.tenantDb.withTenant(async (tx) => {
      const today = hospitalToday(this.clock.now(), await hospitalZone(tx, actor.tenantId));
      const settings = await tx.pharmacySettings.findUnique({
        where: { tenantId: actor.tenantId },
        select: { expiringSoonDays: true },
      });
      const soonDays = settings?.expiringSoonDays ?? 90;
      const rows = await tx.$queryRaw<
        Array<{
          batchId: string;
          medicineId: string;
          code: string;
          name: string;
          batchNumber: string;
          expiryDate: string;
          quantityOnHand: number;
          daysLeft: number;
          total: number;
        }>
      >`SELECT b.id AS "batchId", m.id AS "medicineId", m.code, m.name, b.batch_number AS "batchNumber",
               b.expiry_date::text AS "expiryDate", b.quantity_on_hand AS "quantityOnHand",
               (b.expiry_date - ${today}::date)::int AS "daysLeft",
               (count(*) OVER ())::int AS total
          FROM pharmacy_stock_batches b
          JOIN medicines m ON m.tenant_id = b.tenant_id AND m.id = b.medicine_id
         WHERE b.tenant_id = ${actor.tenantId} AND b.branch_id = ${actor.branchId}
           AND b.quantity_on_hand > 0
           AND b.expiry_date <= (${today}::date + ${soonDays}::int)
         ORDER BY b.expiry_date, m.name, b.id
         LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`;
      return {
        today,
        soonDays,
        page,
        pageSize: PAGE,
        total: rows[0]?.total ?? 0,
        items: rows.map(({ total: _t, ...r }) => r),
      };
    });
  }
}
