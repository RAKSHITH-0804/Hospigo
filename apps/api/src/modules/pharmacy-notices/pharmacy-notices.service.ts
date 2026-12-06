import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { Prisma } from '../../generated/prisma';
import { notFound } from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';

export const PHARMACY_NOTICE_PAGE_SIZE = 25;

/**
 * The smallest notification of the Pharmacy: a row for a branch, shown in the Pharmacy page to the people who may
 * adjust stock there. No email, no push. The row carries a kind, what it is about and small numbers, never a
 * patient's or a person's value. Only the read mark can change.
 */
@Injectable()
export class PharmacyNoticesService {
  constructor(
    private readonly tenantDb: TenantDb,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Writes a notice on the caller's transaction (so it exists only if the change it is about was kept). */
  async create(
    tx: TenantTx,
    input: {
      tenantId: string;
      branchId: string;
      kind: string;
      reference?: { type: string; id: string };
      details?: Record<string, number | string | boolean>;
    },
  ): Promise<void> {
    await tx.pharmacyNotice.create({
      data: {
        tenantId: input.tenantId,
        branchId: input.branchId,
        kind: input.kind,
        referenceType: input.reference?.type ?? null,
        referenceId: input.reference?.id ?? null,
        details: (input.details ?? {}) as Prisma.InputJsonValue,
      },
    });
  }

  /** The notices of this branch, unread first then newest first. */
  async list(actor: PharmacyActor, query: { unread?: boolean; page?: number }) {
    const page = Math.max(query.page ?? 1, 1);
    const take = PHARMACY_NOTICE_PAGE_SIZE;
    return this.tenantDb.withTenant(async (tx) => {
      const where = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        ...(query.unread ? { readAt: null } : {}),
      };
      const [total, unread, rows] = await Promise.all([
        tx.pharmacyNotice.count({ where }),
        tx.pharmacyNotice.count({
          where: { tenantId: actor.tenantId, branchId: actor.branchId, readAt: null },
        }),
        tx.pharmacyNotice.findMany({
          where,
          orderBy: [
            { readAt: { sort: 'asc', nulls: 'first' } },
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
          skip: (page - 1) * take,
          take,
        }),
      ]);
      return {
        page,
        pageSize: take,
        total,
        unread,
        items: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          referenceType: r.referenceType,
          referenceId: r.referenceId,
          details: r.details,
          createdAt: r.createdAt,
          read: r.readAt !== null,
          readAt: r.readAt,
        })),
      };
    });
  }

  /** Marks a notice of this branch read. Marking it twice changes nothing. */
  async markRead(actor: PharmacyActor, id: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const found = await tx.pharmacyNotice.findFirst({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
      });
      if (!found) return notFound();
      if (found.readAt === null) {
        await tx.pharmacyNotice.update({
          where: { tenantId_id: { tenantId: actor.tenantId, id } },
          data: { readBy: actor.userId, readAt: this.clock.now() },
        });
      }
      return { id, read: true };
    });
  }
}
