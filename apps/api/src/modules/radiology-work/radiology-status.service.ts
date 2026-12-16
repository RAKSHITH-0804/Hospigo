import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma';
import { TenantDb } from '../../database/tenant-db';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { parsed } from '../radiology-core/radiology-errors';
import { RADIOLOGY_CONFIG as C, type StudyStatus } from '../radiology-core/radiology.config';
import { parseDateSort, parseStatusFilter } from './radiology-work.rules';

/** Why a report did not reach the patient. */
export type NotSentReason = 'NO_SENDER' | 'NO_PHONE' | 'FAILED' | 'NOT_TRIED';

export type ScanStatusRow = {
  id: string;
  visitId: string;
  /** The OPD token of the visit, as the queue shows it, or null. */
  token: string | null;
  patient: { id: string; uhid: string; name: string };
  /** Null for a walk-in (a reception scan order without a doctor). */
  doctorName: string | null;
  scan: string;
  modality: string | null;
  /** Raised at the reception as an emergency. */
  emergency: boolean;
  status: StudyStatus;
  billedAt: string;
  startedAt: string | null;
  doneAt: string | null;
  reportedAt: string | null;
  /** The current report (opened through the report routes), or null. */
  report: { id: string; version: number; format: string } | null;
  /** Whether the current report reached the patient. Null while there is no report. */
  delivery: { sent: boolean; at: string | null; reason: NotSentReason | null } | null;
};

const REASON: Record<string, NotSentReason> = {
  NOT_SENT_NO_SENDER: 'NO_SENDER',
  NOT_SENT_NO_PHONE: 'NO_PHONE',
  FAILED: 'FAILED',
};

/** Whether the current report reached the patient, from its newest sends (newest first). Null while there is no report. */
export function deliveryOf(
  shares: ReadonlyArray<{ status: string; createdAt: Date }>,
): NonNullable<ScanStatusRow['delivery']> {
  const sent = shares.find((s) => s.status === 'SENT');
  const latest = shares[0];
  return sent
    ? { sent: true, at: sent.createdAt.toISOString(), reason: null }
    : {
        sent: false,
        at: null,
        reason: latest ? (REASON[latest.status] ?? 'FAILED') : 'NOT_TRIED',
      };
}

/**
 * The reception's read-only view of every scan of the active branch and where it stands. Nothing here changes a scan; the
 * only people who see it hold radiology.status.read (a code of its own, not the work list's). The branch always comes
 * from the token.
 */
@Injectable()
export class RadiologyStatusService {
  constructor(private readonly tenantDb: TenantDb) {}

  async list(
    actor: RadiologyActor,
    query: {
      status?: string;
      q?: string;
      doctorId?: string;
      sort?: string;
      page: number;
      pageSize: number;
    },
  ) {
    const statuses = parsed(() =>
      parseStatusFilter(query.status, ['BILLED', 'IN_PROGRESS', 'DONE', 'REPORTED']),
    );
    const order = parsed(() => parseDateSort(query.sort, 'desc'));
    const q = (query.q ?? '').trim().slice(0, C.searchMaxLength);
    const digits = /^[A-Za-z]{0,4}(\d{1,6})$/.exec(q);
    const where: Prisma.RadiologyStudyWhereInput = {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      status: { in: statuses },
      ...(query.doctorId && C.idPattern.test(query.doctorId)
        ? { visit: { doctorProfileId: query.doctorId } }
        : {}),
      ...(q
        ? {
            OR: [
              { nameSnapshot: { contains: q, mode: 'insensitive' } },
              { patient: { name: { contains: q, mode: 'insensitive' } } },
              { patient: { uhid: { contains: q, mode: 'insensitive' } } },
              ...(digits ? [{ visit: { tokenNo: Number(digits[1]) } }] : []),
            ],
          }
        : {}),
    };
    return this.tenantDb.withTenant(async (tx) => {
      const [total, rows, settings, doctors] = await Promise.all([
        tx.radiologyStudy.count({ where }),
        tx.radiologyStudy.findMany({
          where,
          orderBy: [{ createdAt: order }, { id: order }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          select: {
            id: true,
            visitId: true,
            nameSnapshot: true,
            modality: true,
            emergency: true,
            status: true,
            createdAt: true,
            startedAt: true,
            doneAt: true,
            reportedAt: true,
            patient: { select: { id: true, uhid: true, name: true } },
            visit: {
              select: {
                tokenNo: true,
                doctor: { select: { user: { select: { displayName: true } } } },
              },
            },
            reports: {
              where: { isCurrent: true },
              select: {
                id: true,
                version: true,
                format: true,
                shares: {
                  orderBy: [{ createdAt: 'desc' }],
                  take: 5,
                  select: { status: true, createdAt: true },
                },
              },
            },
          },
        }),
        tx.opdSettings.findFirst({
          where: { tenantId: actor.tenantId },
          select: { tokenPrefix: true },
        }),
        tx.opdVisit.findMany({
          where: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            radiologyStudies: { some: {} },
          },
          distinct: ['doctorProfileId'],
          select: {
            doctorProfileId: true,
            doctor: { select: { user: { select: { displayName: true } } } },
          },
        }),
      ]);
      const prefix = settings?.tokenPrefix ?? '';
      const items: ScanStatusRow[] = rows.map((r) => {
        const current = r.reports[0] ?? null;
        const delivery: ScanStatusRow['delivery'] = current ? deliveryOf(current.shares) : null;
        return {
          id: r.id,
          visitId: r.visitId,
          token: r.visit.tokenNo === null ? null : `${prefix}${r.visit.tokenNo}`,
          patient: r.patient,
          doctorName: r.visit.doctor?.user.displayName ?? null,
          scan: r.nameSnapshot,
          modality: r.modality,
          emergency: r.emergency,
          status: r.status as StudyStatus,
          billedAt: r.createdAt.toISOString(),
          startedAt: r.startedAt?.toISOString() ?? null,
          doneAt: r.doneAt?.toISOString() ?? null,
          reportedAt: r.reportedAt?.toISOString() ?? null,
          report: current
            ? { id: current.id, version: current.version, format: current.format }
            : null,
          delivery,
        };
      });
      return {
        items,
        total,
        page: query.page,
        pageSize: query.pageSize,
        doctors: doctors
          .flatMap((d) =>
            d.doctorProfileId && d.doctor
              ? [{ id: d.doctorProfileId, name: d.doctor.user.displayName }]
              : [],
          )
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
  }
}
