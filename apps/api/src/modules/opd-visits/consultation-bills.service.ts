import { Injectable } from '@nestjs/common';
import { TenantDb } from '../../database/tenant-db';
import type { Prisma } from '../../generated/prisma';
import { OPD_VISITS_CONFIG as C } from './opd-visits.config';
import type { Actor } from './opd-visits.service';

/** The consultation bills of the active branch, newest first. Reads only; money is whole paise. */
@Injectable()
export class ConsultationBillsService {
  constructor(private readonly tenantDb: TenantDb) {}

  async list(actor: Actor, query: { q?: string; page: number; pageSize: number }) {
    const q = (query.q ?? '').trim().slice(0, C.listSearchMaxLength);
    const match = { contains: q, mode: 'insensitive' as const };
    const where: Prisma.BillWhereInput = {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      billType: 'CONSULTATION',
      ...(q
        ? {
            OR: [
              { billNumber: match },
              { receipts: { some: { receiptNumber: match } } },
              { visit: { patient: { name: match } } },
              { visit: { patient: { uhid: match } } },
            ],
          }
        : {}),
    };
    return this.tenantDb.withTenant(async (tx) => {
      const [total, rows] = await Promise.all([
        tx.bill.count({ where }),
        tx.bill.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          select: {
            id: true,
            visitId: true,
            billNumber: true,
            createdAt: true,
            totalPaise: true,
            paidPaise: true,
            refundedPaise: true,
            receipts: { orderBy: { createdAt: 'asc' }, select: { receiptNumber: true } },
            visit: {
              select: {
                patient: { select: { uhid: true, name: true } },
                doctor: { select: { user: { select: { displayName: true } } } },
              },
            },
          },
        }),
      ]);
      return {
        items: rows.map((b) => ({
          id: b.id,
          visitId: b.visitId,
          billNumber: b.billNumber,
          receiptNumbers: b.receipts.map((r) => r.receiptNumber),
          createdAt: b.createdAt.toISOString(),
          totalPaise: b.totalPaise,
          paidPaise: b.paidPaise,
          refundedPaise: b.refundedPaise,
          patient: { uhid: b.visit.patient.uhid, name: b.visit.patient.name },
          doctorName: b.visit.doctor?.user.displayName ?? null,
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
      };
    });
  }
}
