import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { normalizePhoneIN } from '../../common/phone.normalize';
import { TenantDb } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { HospitalSenderService } from '../messaging/hospital-sender.service';
import { MESSAGE_PROVIDER, type MessageProvider } from '../messaging/message.provider';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { conflict, forbidden, notFound, radiologyError } from '../radiology-core/radiology-errors';
import { scopeFilter, studyScope } from '../radiology-core/radiology-scope';
import {
  RADIOLOGY_AUDIT,
  REPORT_SHARE,
  type ReportShareStatus,
} from '../radiology-core/radiology.config';
import { RadiologySendFileService } from './radiology-send-file.service';
import { RadiologySettingsService } from './radiology-settings.service';

/** The most unseen notices one doctor's indicator reads at once. */
const NOTICE_LIST_MAX = 500;

/** The words the patient gets when no file can go with them. No link: the patient collects the report from the hospital. */
function shareText(hospitalName: string): string {
  return `${hospitalName}: your radiology report is ready. Please collect it from the hospital.`;
}

/** The short text under the report file. */
function shareCaption(hospitalName: string): string {
  return `${hospitalName}: your radiology report is attached.`;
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
    private readonly settings: RadiologySettingsService,
    private readonly senders: HospitalSenderService,
    private readonly sendFiles: RadiologySendFileService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async forVisit(actor: RadiologyActor, visitId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const scope = await studyScope(tx, this.access, actor);
      const only = scopeFilter(scope);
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
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          visitId,
          status: { not: 'NOT_DONE' },
        },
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
      // the doctor's own "new report" notices that are still unseen (staff have none)
      const unseen = scope.ownDoctorId
        ? new Set(
            (
              await tx.radiologyReportNotice.findMany({
                where: {
                  tenantId: actor.tenantId,
                  doctorProfileId: scope.ownDoctorId,
                  studyId: { in: rows.map((r) => r.id) },
                  seenAt: null,
                },
                select: { reportId: true },
              })
            ).map((n) => n.reportId),
          )
        : new Set<string>();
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
                  unseen: unseen.has(current.id),
                }
              : null,
          };
        }),
      };
    });
  }

  /**
   * The scans and reports of ONE patient across all visits and reception orders of the active branch (the patient page's
   * Reports tab). Radiology and reception staff see every scan of the patient; a doctor who may read any patient's history
   * sees them all too; any other doctor only the scans of their own visits; a person with no scope sees nothing.
   * Needs the right to read the patient registry as well, so the list never reaches someone who cannot open the patient.
   */
  async forPatient(
    actor: RadiologyActor,
    patientId: string,
    query: { page: number; pageSize: number },
  ) {
    return this.tenantDb.withTenant(async (tx) => {
      if (!(await this.access.can('patients.registry.read', actor.branchId))) {
        return forbidden('PATIENT_RECORD_NOT_ALLOWED');
      }
      const only = scopeFilter(await studyScope(tx, this.access, actor));
      if (!only) {
        return notFound();
      }
      const patient = await tx.patient.findFirst({
        where: { id: patientId, tenantId: actor.tenantId },
        select: { id: true },
      });
      if (!patient) {
        return notFound();
      }
      const where = {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        patientId,
        status: { not: 'NOT_DONE' },
        // a doctor without the history right: only the studies of their own visits
        ...(only.visit ? { visit: only.visit } : {}),
      };
      const total = await tx.radiologyStudy.count({ where });
      const rows = await tx.radiologyStudy.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          codeSnapshot: true,
          nameSnapshot: true,
          modality: true,
          status: true,
          emergency: true,
          createdAt: true,
          reportedAt: true,
          visit: {
            select: {
              visitType: true,
              doctor: { select: { user: { select: { displayName: true } } } },
            },
          },
          reports: {
            where: { isCurrent: true },
            select: {
              id: true,
              version: true,
              format: true,
              contentType: true,
              sizeBytes: true,
              createdAt: true,
            },
          },
        },
      });
      return {
        total,
        page: query.page,
        pageSize: query.pageSize,
        items: rows.map((r) => {
          const current = r.reports[0];
          return {
            id: r.id,
            code: r.codeSnapshot,
            name: r.nameSnapshot,
            modality: r.modality,
            status: r.status,
            emergency: r.emergency,
            // the day the scan was ordered and paid; the report day is shown once there is a report
            orderedAt: r.createdAt.toISOString(),
            reportedAt: r.reportedAt?.toISOString() ?? null,
            // empty for a walk-in (a reception order with no referring doctor)
            doctorName: r.visit.doctor?.user.displayName ?? null,
            orderType: r.visit.visitType,
            report: current
              ? {
                  id: current.id,
                  version: current.version,
                  format: current.format,
                  contentType: current.contentType,
                  sizeBytes: current.sizeBytes,
                  createdAt: current.createdAt.toISOString(),
                }
              : null,
          };
        }),
      };
    });
  }

  /**
   * The doctor's "New scan report" indicator: how many report notices are still unseen, and for which visits (so the queue can
   * mark the rows). A person with no doctor profile has none. The count of one doctor never includes another doctor's.
   */
  async notices(actor: RadiologyActor): Promise<{
    count: number;
    visits: Array<{ visitId: string; reports: number }>;
    /** Of those, the reports of inpatient orders, by admission: they open from the patient's file. */
    admissions?: Array<{ admissionId: string; ipNumber: string; reports: number }>;
    /** Instead of that, for a doctor who may not open inpatient files: each report, to open directly. */
    ownFiles?: Array<{ reportId: string; name: string; ipNumber: string }>;
  }> {
    const [admissionsRead, sheetsRead] = await Promise.all([
      this.access.can('ipd.admissions.read', actor.branchId, 'IPD'),
      this.access.can('ipd.sheets.read', actor.branchId, 'IPD'),
    ]);
    const opensFiles = admissionsRead && sheetsRead;
    return this.tenantDb.withTenant(async (tx) => {
      const profile = await tx.doctorProfile.findFirst({
        where: { tenantId: actor.tenantId, userId: actor.userId },
        select: { id: true },
      });
      if (!profile) {
        return { count: 0, visits: [] };
      }
      const rows = await tx.radiologyReportNotice.findMany({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          doctorProfileId: profile.id,
          seenAt: null,
          // only the latest version: an older one still unseen is neither counted nor linked
          report: { isCurrent: true },
        },
        orderBy: [{ createdAt: 'desc' }],
        take: NOTICE_LIST_MAX,
        select: {
          reportId: true,
          study: {
            select: {
              visitId: true,
              nameSnapshot: true,
              visit: {
                select: {
                  ipdOrders: {
                    take: 1,
                    select: { admissionId: true, admission: { select: { ipNumber: true } } },
                  },
                },
              },
            },
          },
        },
      });
      const byVisit = new Map<string, number>();
      const byAdmission = new Map<
        string,
        { admissionId: string; ipNumber: string; reports: number }
      >();
      const ownFiles: Array<{ reportId: string; name: string; ipNumber: string }> = [];
      for (const r of rows) {
        byVisit.set(r.study.visitId, (byVisit.get(r.study.visitId) ?? 0) + 1);
        const order = r.study.visit.ipdOrders[0];
        if (!order) continue;
        // not split off: it stays counted in the doctor's ordinary bell
        if (!opensFiles) {
          ownFiles.push({
            reportId: r.reportId,
            name: r.study.nameSnapshot,
            ipNumber: order.admission.ipNumber,
          });
          continue;
        }
        const found = byAdmission.get(order.admissionId) ?? {
          admissionId: order.admissionId,
          ipNumber: order.admission.ipNumber,
          reports: 0,
        };
        found.reports += 1;
        byAdmission.set(order.admissionId, found);
      }
      return {
        count: rows.length,
        visits: [...byVisit].map(([visitId, reports]) => ({ visitId, reports })),
        ...(byAdmission.size > 0 ? { admissions: [...byAdmission.values()] } : {}),
        ...(ownFiles.length > 0 ? { ownFiles } : {}),
      };
    });
  }

  /** The button "Send to patient": the same send as the automatic one, but a refusal is an error the person sees. */
  async share(actor: RadiologyActor, reportId: string) {
    const result = await this.deliver(actor, reportId, false);
    switch (result.outcome) {
      case 'SENT':
        return {
          id: result.id,
          reportId,
          channel: REPORT_SHARE.channel,
          status: 'SENT' as const,
          sentAt: result.sentAt.toISOString(),
        };
      case 'NOT_CURRENT':
        return conflict('NOT_CURRENT');
      case 'NOT_SENT_NO_PHONE':
        return conflict('PATIENT_PHONE_MISSING');
      case 'NOT_SENT_NO_SENDER':
        return conflict('SENDER_NOT_SET_UP');
      case 'TOO_SOON':
        return conflict('SHARE_TOO_SOON');
      default:
        throw radiologyError(502, 'RADIOLOGY_CONFLICT', { reason: 'SEND_FAILED' });
    }
  }

  /**
   * Right after a report is saved: tell the patient it is ready, when the hospital's setting "Send reports automatically"
   * is on. It never fails the caller: the report is already saved, and whatever happened (sent, no phone number, no
   * sender, a failed try) is written down as the record of that send. Returns the outcome for the screen.
   */
  async autoSend(
    actor: RadiologyActor,
    reportId: string,
  ): Promise<{ status: ReportShareStatus | 'OFF' | 'TOO_SOON' | 'NOT_CURRENT' }> {
    try {
      const on = await this.tenantDb.withTenant((tx) =>
        this.settings.autoSendIn(tx, actor.tenantId),
      );
      if (!on) {
        return { status: 'OFF' };
      }
      const result = await this.deliver(actor, reportId, true);
      return { status: result.outcome };
    } catch (error) {
      this.logger.warn(`an automatic send of a report did not complete: ${String(error)}`);
      return { status: 'FAILED' };
    }
  }

  /**
   * The one place that sends. It reads the patient's registered phone for this call only (never kept), refuses a second
   * send of the same report within the cooldown, and writes one record per outcome (no number, no text). `automatic` marks
   * a send the system made on its own (the person of record is then the one who saved the report) and also writes down the
   * outcomes that need no error, so the status screens can say "not sent: no number".
   */
  private async deliver(
    actor: RadiologyActor,
    reportId: string,
    automatic: boolean,
  ): Promise<
    | { outcome: 'SENT'; id: string; sentAt: Date }
    | {
        outcome: 'NOT_SENT_NO_PHONE' | 'NOT_SENT_NO_SENDER' | 'TOO_SOON' | 'NOT_CURRENT' | 'FAILED';
      }
  > {
    const now = this.clock.now();
    let failedStudyId: string | null = null;
    // The hospital's own sender is opened for this one send (never logged, never returned). Without it nothing is sent.
    const sender = await this.senders.resolve();
    // The report file goes with the message; if it cannot be read the text still goes.
    const file = sender
      ? await this.sendFiles.fileFor(actor, reportId).catch((e: unknown) => {
          this.logger.warn(`a report file could not be read for sending: ${String(e)}`);
          return null;
        })
      : null;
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
          return { outcome: 'NOT_CURRENT' as const };
        }
        // Taking the scan's row first queues two sends of the same report: the second one sees the first one's record.
        const locked = await tx.radiologyStudy.updateMany({
          where: { id: report.studyId, tenantId: actor.tenantId, branchId: actor.branchId },
          data: { updatedAt: now },
        });
        if (locked.count !== 1) {
          return notFound();
        }
        const record = async (status: Exclude<ReportShareStatus, 'FAILED'>) => {
          const row = await tx.radiologyReportShare.create({
            data: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              reportId: report.id,
              studyId: report.studyId,
              channel: REPORT_SHARE.channel,
              status,
              sentBy: actor.userId,
              automatic,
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
              metadata: {
                channel: REPORT_SHARE.channel,
                status,
                version: report.version,
                automatic,
              },
            },
          });
          return row;
        };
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
          return { outcome: 'TOO_SOON' as const };
        }
        const phone = this.phoneOf(report.study.patient.phone);
        if (!phone) {
          // a person pressing Send is told at once (and nothing is recorded); the automatic send keeps the record
          if (automatic) {
            await record('NOT_SENT_NO_PHONE');
          }
          return { outcome: 'NOT_SENT_NO_PHONE' as const };
        }
        if (!sender) {
          await record('NOT_SENT_NO_SENDER');
          return { outcome: 'NOT_SENT_NO_SENDER' as const };
        }
        const hospital = await tx.hospital.findFirst({
          where: { id: actor.tenantId },
          select: { name: true },
        });
        failedStudyId = report.studyId;
        const hospitalName = hospital?.name ?? '';
        if (file && this.messages.sendDocument) {
          await this.messages.sendDocument(
            REPORT_SHARE.channel,
            phone,
            { ...file, caption: shareCaption(hospitalName) },
            { sender },
          );
        } else {
          await this.messages.send(REPORT_SHARE.channel, phone, shareText(hospitalName), {
            sender,
          });
        }
        const row = await record('SENT');
        return { outcome: 'SENT' as const, id: row.id, sentAt: row.createdAt };
      });
    } catch (error) {
      if (failedStudyId === null) {
        throw error;
      }
      // the provider refused: the failed try is written down (without the number)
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
              automatic,
            },
          });
        })
        .catch((e: unknown) => this.logger.warn(`could not record a failed send: ${String(e)}`));
      return { outcome: 'FAILED' as const };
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
