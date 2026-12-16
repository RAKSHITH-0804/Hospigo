import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { normalizePhoneIN } from '../../common/phone.normalize';
import { TenantDb } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { MESSAGE_PROVIDER, type MessageProvider } from '../messaging/message.provider';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { conflict, notFound, radiologyError } from '../radiology-core/radiology-errors';
import { scopeFilter, studyScope } from '../radiology-core/radiology-scope';
import { RADIOLOGY_AUDIT, REPORT_SHARE } from '../radiology-core/radiology.config';

/** The words the patient gets. No link and no file: the patient collects the report from the hospital. */
function shareText(hospitalName: string): string {
  return `${hospitalName}: your radiology report is ready. Please collect it from the hospital.`;
}

/**
 * Radiology R6: what the doctor and the patient copy need.
 *   - forVisit: the scans of one visit with the current report of each (a doctor sees only their own visits).
 *   - share: sends "your report is ready" to the patient through the message provider (the dev driver only). The patient's
 *     phone is read for this one call and is never kept: the record holds who, when, the channel and whether it went.
 */
@Injectable()
export class RadiologyDeliveryService {
  private readonly logger = new Logger(RadiologyDeliveryService.name);

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    @Inject(MESSAGE_PROVIDER) private readonly messages: MessageProvider,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async forVisit(actor: RadiologyActor, visitId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const only = scopeFilter(await studyScope(tx, this.access, actor));
      if (!only) {
        return notFound();
      }
      // a visit of another doctor answers exactly like a visit that does not exist
      const visit = await tx.opdVisit.findFirst({
        where: {
          id: visitId,
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          ...(only.visit ?? {}),
        },
        select: { id: true, patient: { select: { phone: true } } },
      });
      if (!visit) {
        return notFound();
      }
      const canShare = await this.access.can('radiology.report.share', actor.branchId, 'RADIOLOGY');
      const rows = await tx.radiologyStudy.findMany({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, visitId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          codeSnapshot: true,
          nameSnapshot: true,
          modality: true,
          status: true,
          doneAt: true,
          reportedAt: true,
          reports: {
            where: { isCurrent: true },
            select: {
              id: true,
              version: true,
              format: true,
              contentType: true,
              sizeBytes: true,
              createdAt: true,
              shares: {
                where: { status: 'SENT' },
                orderBy: [{ createdAt: 'desc' }],
                take: 1,
                select: { createdAt: true },
              },
            },
          },
        },
      });
      const phoneKnown = this.phoneOf(visit.patient.phone) !== null;
      return {
        // a person who may send sees only whether sending can work, never the number
        ...(canShare ? { patientHasPhone: phoneKnown } : {}),
        items: rows.map((r) => {
          const current = r.reports[0];
          return {
            id: r.id,
            code: r.codeSnapshot,
            name: r.nameSnapshot,
            modality: r.modality,
            status: r.status,
            doneAt: r.doneAt?.toISOString() ?? null,
            reportedAt: r.reportedAt?.toISOString() ?? null,
            report: current
              ? {
                  id: current.id,
                  version: current.version,
                  format: current.format,
                  contentType: current.contentType,
                  sizeBytes: current.sizeBytes,
                  createdAt: current.createdAt.toISOString(),
                  lastSharedAt: current.shares[0]?.createdAt.toISOString() ?? null,
                }
              : null,
          };
        }),
      };
    });
  }

  async share(actor: RadiologyActor, reportId: string) {
    const now = this.clock.now();
    let failedStudyId: string | null = null;
    try {
      return await this.tenantDb.withTenant(async (tx) => {
        const report = await tx.radiologyReport.findFirst({
          where: { id: reportId, tenantId: actor.tenantId, branchId: actor.branchId },
          select: {
            id: true,
            studyId: true,
            version: true,
            isCurrent: true,
            study: { select: { patient: { select: { phone: true } } } },
          },
        });
        if (!report) {
          return notFound();
        }
        if (!report.isCurrent) {
          return conflict('NOT_CURRENT');
        }
        const phone = this.phoneOf(report.study.patient.phone);
        if (!phone) {
          return conflict('PATIENT_PHONE_MISSING');
        }
        // Taking the scan's row first queues two sends of the same report: the second one sees the first one's record.
        const locked = await tx.radiologyStudy.updateMany({
          where: { id: report.studyId, tenantId: actor.tenantId, branchId: actor.branchId },
          data: { updatedAt: now },
        });
        if (locked.count !== 1) {
          return notFound();
        }
        const since = new Date(now.getTime() - REPORT_SHARE.cooldownSeconds * 1000);
        const recent = await tx.radiologyReportShare.findFirst({
          where: {
            tenantId: actor.tenantId,
            reportId: report.id,
            status: 'SENT',
            createdAt: { gt: since },
          },
          select: { id: true },
        });
        if (recent) {
          return conflict('SHARE_TOO_SOON');
        }
        const hospital = await tx.hospital.findFirst({
          where: { id: actor.tenantId },
          select: { name: true },
        });
        failedStudyId = report.studyId;
        await this.messages.send(REPORT_SHARE.channel, phone, shareText(hospital?.name ?? ''));
        const row = await tx.radiologyReportShare.create({
          data: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            reportId: report.id,
            studyId: report.studyId,
            channel: REPORT_SHARE.channel,
            status: 'SENT',
            sentBy: actor.userId,
          },
          select: { id: true, createdAt: true },
        });
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            branchId: actor.branchId,
            action: RADIOLOGY_AUDIT.reportShare,
            entityType: 'radiology_report',
            entityId: report.id,
            // channel and result only: never the number or the words
            metadata: { channel: REPORT_SHARE.channel, status: 'SENT', version: report.version },
          },
        });
        return {
          id: row.id,
          reportId: report.id,
          channel: REPORT_SHARE.channel,
          status: 'SENT' as const,
          sentAt: row.createdAt.toISOString(),
        };
      });
    } catch (error) {
      if (failedStudyId === null) {
        throw error;
      }
      // the provider refused: the failed try is written down (without the number), and the caller is told
      this.logger.warn(`a report could not be sent: ${String(error)}`);
      await this.tenantDb
        .withTenant(async (tx) => {
          await tx.radiologyReportShare.create({
            data: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              reportId,
              studyId: failedStudyId!,
              channel: REPORT_SHARE.channel,
              status: 'FAILED',
              sentBy: actor.userId,
            },
          });
        })
        .catch((e: unknown) => this.logger.warn(`could not record a failed send: ${String(e)}`));
      throw radiologyError(502, 'RADIOLOGY_CONFLICT', { reason: 'SEND_FAILED' });
    }
  }

  private phoneOf(raw: string | null): string | null {
    if (!raw) {
      return null;
    }
    try {
      return normalizePhoneIN(raw);
    } catch {
      return null;
    }
  }
}
