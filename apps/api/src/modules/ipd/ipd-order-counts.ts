/** Which inpatient orders wait, have a report no one opened, or had their scan not done. */
import type { TenantTx } from '../../database/tenant-db';
import type { Prisma } from '../../generated/prisma';
import { IPD_ORDER_LIMITS } from './ipd.config';

const OPEN: Prisma.IpdAdmissionWhereInput = { status: { in: ['ADMITTED', 'DISCHARGE_REQUESTED'] } };

/** Ordered and not finished: a test not marked done, or a scan still to be done. */
export const pendingOrderWhere = (scope: Prisma.IpdOrderWhereInput): Prisma.IpdOrderWhereInput => ({
  ...scope,
  status: 'ORDERED',
  admission: { is: OPEN },
  order: {
    is: {
      OR: [
        { radiologyStudy: { is: null } },
        { radiologyStudy: { is: { status: { in: ['BILLED', 'IN_PROGRESS'] } } } },
      ],
    },
  },
});

/** A report of a standing order that no one has opened. */
export const unreadReportWhere = (scope: Prisma.IpdOrderWhereInput): Prisma.IpdOrderWhereInput => ({
  ...scope,
  status: 'ORDERED',
  admission: { is: OPEN },
  order: {
    is: {
      radiologyStudy: {
        is: { status: 'REPORTED', reports: { some: { isCurrent: true, views: { none: {} } } } },
      },
    },
  },
});

export const notDoneSince = (
  scope: Prisma.IpdOrderWhereInput,
  since: Date,
): Prisma.IpdOrderWhereInput => ({
  ...scope,
  status: 'NOT_DONE',
  cancelledAt: { gte: since },
  admission: { is: OPEN },
});

/** How many files the dashboard links to; the number beside them is the whole count. */
const LINKED = 5;

/** The order figures of the dashboard. Nothing is sent for a figure of zero. */
export async function orderFigures(
  tx: TenantTx,
  branch: { tenantId: string; branchId: string },
  now: Date,
  may: { raises: boolean; reports: boolean; links: boolean },
) {
  const since = new Date(now.getTime() - IPD_ORDER_LIMITS.notDoneHours * 3_600_000);
  const figure = async <K extends string>(
    key: K,
    allowed: boolean,
    where: Prisma.IpdOrderWhereInput,
  ) => {
    if (!allowed) return {};
    const count = await tx.ipdOrder.count({ where });
    if (count === 0) return {};
    const files = may.links
      ? await tx.ipdAdmission.findMany({
          where: { ...branch, orders: { some: where } },
          select: { id: true, ipNumber: true },
          orderBy: { ipNumber: 'asc' },
          take: LINKED,
        })
      : [];
    return { [key]: count, [`${key}Files`]: files };
  };
  return {
    ...(await figure('ordersPending', may.raises, pendingOrderWhere(branch))),
    ...(await figure('reportsUnread', may.reports, unreadReportWhere(branch))),
    ...(await figure('scansNotDone', may.raises, notDoneSince(branch, since))),
  };
}
