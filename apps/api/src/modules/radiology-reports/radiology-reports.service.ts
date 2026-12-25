import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { STORAGE_SERVICE, StorageService } from '../storage/storage.service';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { conflict, invalid, notFound, parsed } from '../radiology-core/radiology-errors';
import { scopeFilter, studyScope } from '../radiology-core/radiology-scope';
import {
  RADIOLOGY_AUDIT,
  RADIOLOGY_CONFIG as C,
  REPORT_FORMATS,
  TYPED_REPORT,
  type ReportFormat,
} from '../radiology-core/radiology.config';
import { inspectReportFile, ReportFileError } from './report-file';
import { RadiologyDeliveryService } from './radiology-delivery.service';
import { loadReportContent } from './radiology-report-data';
import { RadiologyReportPdfService } from './radiology-report-pdf.service';
import { parseTypedReport } from './radiology-typed-report.rules';

export type ReportView = {
  id: string;
  version: number;
  format: string;
  contentType: string | null;
  sizeBytes: number | null;
  originalFilename: string | null;
  isCurrent: boolean;
  reason: string | null;
  uploadedBy: { id: string; name: string };
  createdAt: string;
};

export type UploadedFile = { buffer: Buffer; originalname: string } | undefined;

type ReportRow = {
  id: string;
  version: number;
  format: string;
  contentType: string | null;
  sizeBytes: number | null;
  originalFilename: string | null;
  isCurrent: boolean;
  reason: string | null;
  createdAt: Date;
  uploader: { id: string; displayName: string };
};

const REPORT_SELECT = {
  id: true,
  version: true,
  format: true,
  contentType: true,
  sizeBytes: true,
  originalFilename: true,
  isCurrent: true,
  reason: true,
  createdAt: true,
  uploader: { select: { id: true, displayName: true } },
} as const;

export function reportView(r: ReportRow): ReportView {
  return {
    id: r.id,
    version: r.version,
    format: r.format,
    contentType: r.contentType,
    sizeBytes: r.sizeBytes,
    originalFilename: r.originalFilename,
    isCurrent: r.isCurrent,
    reason: r.reason,
    uploadedBy: { id: r.uploader.id, name: r.uploader.displayName },
    createdAt: r.createdAt.toISOString(),
  };
}

const isUniqueViolation = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === 'P2002';

/**
 * Radiology R5: the radiologist's report. The file is checked by its real bytes, stored through StorageService under the
 * hospital's own prefix (never in the database), and kept as a VERSION; a replacement keeps every older version and needs a
 * reason. Every time a report is opened it is written to the views log. The first report belongs to a scan that is DONE and
 * makes it REPORTED; replacing is a separate permission that only the radiologist holds.
 */
@Injectable()
export class RadiologyReportsService {
  private readonly logger = new Logger(RadiologyReportsService.name);

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    private readonly delivery: RadiologyDeliveryService,
    private readonly pdf: RadiologyReportPdfService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The first report of a scan (a Word or PDF file). */
  upload(actor: RadiologyActor, studyId: string, file: UploadedFile) {
    return this.saveFile(actor, studyId, file, null, 'FIRST');
  }

  /** A new version of the report (a file); older versions are kept. The reason is written down. */
  replace(actor: RadiologyActor, studyId: string, file: UploadedFile, reason: unknown) {
    if (typeof reason !== 'string') {
      return invalid('reason', 'REQUIRED');
    }
    const text = reason.trim();
    if (text.length < 3) {
      return invalid('reason', 'TOO_SHORT');
    }
    if (text.length > C.reasonMax) {
      return invalid('reason', 'TOO_LONG');
    }
    return this.saveFile(actor, studyId, file, text, 'REPLACE');
  }

  /** The first report of a scan, typed in the website (Findings and Impression). The radiologist only. */
  typedFirst(actor: RadiologyActor, studyId: string, body: unknown) {
    const input = parsed(() => parseTypedReport(body, false));
    return this.saveTyped(actor, studyId, input, 'FIRST');
  }

  /** A new typed version of the report (the text is edited as a new version; the reason is written down). */
  typedReplace(actor: RadiologyActor, studyId: string, body: unknown) {
    const input = parsed(() => parseTypedReport(body, true));
    return this.saveTyped(actor, studyId, input, 'REPLACE');
  }

  async versions(actor: RadiologyActor, studyId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      await this.requireStudy(tx, actor, studyId, true);
      const rows = await tx.radiologyReport.findMany({
        where: { tenantId: actor.tenantId, studyId },
        orderBy: [{ version: 'desc' }],
        select: REPORT_SELECT,
      });
      return { items: rows.map(reportView) };
    });
  }

  /**
   * Opens a report for reading; the opening is logged in the same transaction. A file report streams its stored file; a
   * typed report is made into a PDF with the hospital's letterhead. A doctor opening it marks their own "new report" notice
   * as seen.
   */
  async open(actor: RadiologyActor, reportId: string, options: { anyDoctor?: boolean } = {}) {
    const opened = await this.tenantDb.withTenant(async (tx) => {
      // a doctor opens only the reports of their own visits; anything else answers as if it did not exist
      // (the inpatient file has already decided, from the admission's own order: see IpdOrdersService.report)
      const only: ReturnType<typeof scopeFilter> = options.anyDoctor
        ? {}
        : scopeFilter(await studyScope(tx, this.access, actor));
      if (!only) {
        return notFound();
      }
      const row = await tx.radiologyReport.findFirst({
        where: {
          id: reportId,
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          ...(only.visit ? { study: { visit: only.visit } } : {}),
        },
        select: {
          id: true,
          studyId: true,
          version: true,
          format: true,
          storageKey: true,
          contentType: true,
          sizeBytes: true,
          sha256: true,
        },
      });
      const typed = row?.format === 'TYPED';
      if (!row || (!typed && (!row.storageKey || !row.contentType))) {
        return notFound();
      }
      const inline = typed ? true : (REPORT_FORMATS[row.format as ReportFormat]?.inline ?? false);
      await tx.radiologyReportView.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          reportId: row.id,
          studyId: row.studyId,
          viewedBy: actor.userId,
          viewKind: inline ? 'VIEW' : 'DOWNLOAD',
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: RADIOLOGY_AUDIT.reportView,
          entityType: 'radiology_report',
          entityId: row.id,
          metadata: { version: row.version, kind: inline ? 'VIEW' : 'DOWNLOAD' },
        },
      });
      await this.markSeen(tx, actor, row.id);
      const content = typed
        ? await loadReportContent(tx, this.access, actor, row.id, options)
        : null;
      if (typed && !content) {
        return notFound();
      }
      return { row, inline, typed, content };
    });
    if (opened.typed && opened.content) {
      const bytes = await this.pdf.build(actor, opened.content);
      return {
        stream: Readable.from([bytes]) as Readable,
        contentType: TYPED_REPORT.contentType,
        sizeBytes: bytes.length as number | null,
        sha256: null as string | null,
        inline: true,
        filename: `radiology-report-v${opened.row.version}.${TYPED_REPORT.extension}`,
      };
    }
    const storageKey = opened.row.storageKey;
    const contentType = opened.row.contentType;
    if (!storageKey || !contentType) {
      return notFound();
    }
    let stream: Readable;
    try {
      stream = await this.storage.get(actor.tenantId, storageKey);
    } catch {
      return notFound();
    }
    return {
      stream,
      contentType,
      sizeBytes: opened.row.sizeBytes as number | null,
      sha256: opened.row.sha256 as string | null,
      inline: opened.inline,
      filename: `radiology-report-v${opened.row.version}.${REPORT_FORMATS[opened.row.format as ReportFormat].extension}`,
    };
  }

  /**
   * The text of a typed report and everything its letterhead copy needs, for the print page (and to fill the editor). The
   * opening is logged like any other. Only a typed report has this (a file report prints as the file it is).
   */
  async printData(actor: RadiologyActor, reportId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const content = await loadReportContent(tx, this.access, actor, reportId);
      if (!content) {
        return notFound();
      }
      if (content.report.format !== 'TYPED') {
        return conflict('NOT_TYPED');
      }
      await tx.radiologyReportView.create({
        data: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          reportId: content.report.id,
          studyId: content.report.studyId,
          viewedBy: actor.userId,
          viewKind: 'VIEW',
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          branchId: actor.branchId,
          action: RADIOLOGY_AUDIT.reportView,
          entityType: 'radiology_report',
          entityId: content.report.id,
          metadata: { version: content.report.version, kind: 'VIEW' },
        },
      });
      await this.markSeen(tx, actor, content.report.id);
      return {
        report: {
          id: content.report.id,
          version: content.report.version,
          isCurrent: content.report.isCurrent,
          createdAt: content.report.createdAt.toISOString(),
          findings: content.report.findings ?? '',
          impression: content.report.impression ?? '',
          reason: content.report.reason,
        },
        radiologistName: content.radiologistName,
        scan: {
          name: content.scan.name,
          modality: content.scan.modality,
          doneAt: content.scan.doneAt?.toISOString() ?? null,
        },
        patient: content.patient,
        doctorName: content.doctorName,
        branchName: content.branchName,
        visitDate: content.visitDate,
      };
    });
  }

  /** A doctor who opens a report has seen their own "new scan report" notice for it (never another doctor's). */
  private async markSeen(tx: TenantTx, actor: RadiologyActor, reportId: string): Promise<void> {
    const profile = await tx.doctorProfile.findFirst({
      where: { tenantId: actor.tenantId, userId: actor.userId },
      select: { id: true },
    });
    if (!profile) {
      return;
    }
    await tx.radiologyReportNotice.updateMany({
      where: { tenantId: actor.tenantId, reportId, doctorProfileId: profile.id, seenAt: null },
      data: { seenAt: this.clock.now() },
    });
  }

  // ------------------------------------------------------------------------------------ the write

  /** A file report (Word or PDF): the real type is read from the bytes, the file is stored, then the version is written. */
  private async saveFile(
    actor: RadiologyActor,
    studyId: string,
    file: UploadedFile,
    reason: string | null,
    mode: 'FIRST' | 'REPLACE',
  ) {
    if (!file || !Buffer.isBuffer(file.buffer)) {
      return invalid('file', 'REQUIRED');
    }
    let checked;
    try {
      checked = inspectReportFile(file.buffer, file.originalname ?? '');
    } catch (error) {
      if (error instanceof ReportFileError) {
        return invalid('file', error.reason);
      }
      throw error;
    }
    // cheap refusals first, before any file is written
    await this.tenantDb.withTenant(async (tx) => {
      const study = await this.requireStudy(tx, actor, studyId);
      this.requireStep(study.status, mode);
    });

    const key = `radiology/reports/${studyId}/${randomUUID()}.${checked.extension}`;
    await this.storage.put(actor.tenantId, key, file.buffer);
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    let saved;
    try {
      saved = await this.writeVersion(actor, studyId, mode, reason, {
        format: checked.format,
        storageKey: key,
        contentType: checked.contentType,
        originalFilename: checked.displayName,
        sizeBytes: file.buffer.length,
        sha256,
        findings: null,
        impression: null,
      });
    } catch (error) {
      // the write failed: the file just stored belongs to no record, so it is taken away again
      await this.storage.delete(actor.tenantId, key).catch((e: unknown) => {
        this.logger.warn(`could not remove an unused report file: ${String(e)}`);
      });
      throw error;
    }
    return this.finish(actor, saved);
  }

  /** A typed report: the text is kept in the database, no file is made. */
  private async saveTyped(
    actor: RadiologyActor,
    studyId: string,
    input: { findings: string; impression: string; reason: string | null },
    mode: 'FIRST' | 'REPLACE',
  ) {
    await this.tenantDb.withTenant(async (tx) => {
      const study = await this.requireStudy(tx, actor, studyId);
      this.requireStep(study.status, mode);
    });
    const saved = await this.writeVersion(actor, studyId, mode, input.reason, {
      format: 'TYPED',
      storageKey: null,
      contentType: null,
      originalFilename: null,
      sizeBytes: null,
      sha256: null,
      findings: input.findings,
      impression: input.impression,
    });
    return this.finish(actor, saved);
  }

  /**
   * After the report is saved: tell the patient automatically when the hospital's setting is on. It never fails the save
   * (the report exists); the screen is told what happened to the message.
   */
  private async finish(actor: RadiologyActor, saved: { report: ReportView; studyStatus: string }) {
    const delivery = await this.delivery.autoSend(actor, saved.report.id);
    return { ...saved, delivery };
  }

  /**
   * The one write of a report version (file or typed): it takes the scan's row, keeps the version line without gaps, makes
   * the new version the current one, moves a DONE scan to REPORTED, leaves the ordering doctor a "new scan report" notice and
   * writes the audit row, all in one transaction.
   */
  private async writeVersion(
    actor: RadiologyActor,
    studyId: string,
    mode: 'FIRST' | 'REPLACE',
    reason: string | null,
    payload: {
      format: string;
      storageKey: string | null;
      contentType: string | null;
      originalFilename: string | null;
      sizeBytes: number | null;
      sha256: string | null;
      findings: string | null;
      impression: string | null;
    },
  ): Promise<{ report: ReportView; studyStatus: string }> {
    const now = this.clock.now();
    try {
      return await this.tenantDb.withTenant(async (tx) => {
        // Taking the scan's row first makes two reports for the same scan queue here: the second one reads the versions
        // the first one left, so the version line never has a gap or two current versions.
        const locked = await tx.radiologyStudy.updateMany({
          where: {
            id: studyId,
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            status: { in: ['DONE', 'REPORTED'] },
          },
          data: { updatedAt: now },
        });
        if (locked.count !== 1) {
          return conflict('STUDY_STATE');
        }
        const study = await this.requireStudy(tx, actor, studyId);
        this.requireStep(study.status, mode);
        const top = await tx.radiologyReport.aggregate({
          where: { tenantId: actor.tenantId, studyId },
          _max: { version: true },
        });
        const last = top._max.version ?? 0;
        if (mode === 'FIRST' ? last !== 0 : last === 0) {
          return conflict(mode === 'FIRST' ? 'REPORT_EXISTS' : 'NO_REPORT_YET');
        }
        if (last > 0) {
          await tx.radiologyReport.updateMany({
            where: { tenantId: actor.tenantId, studyId, isCurrent: true },
            data: { isCurrent: false },
          });
        }
        const created = await tx.radiologyReport.create({
          data: {
            tenantId: actor.tenantId,
            branchId: actor.branchId,
            studyId,
            version: last + 1,
            format: payload.format,
            storageKey: payload.storageKey,
            contentType: payload.contentType,
            originalFilename: payload.originalFilename,
            sizeBytes: payload.sizeBytes,
            sha256: payload.sha256,
            findings: payload.findings,
            impression: payload.impression,
            reason,
            uploadedBy: actor.userId,
          },
          select: REPORT_SELECT,
        });
        if (mode === 'FIRST') {
          const moved = await tx.radiologyStudy.updateMany({
            where: {
              id: studyId,
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              status: 'DONE',
            },
            data: { status: 'REPORTED', reportedAt: now },
          });
          if (moved.count !== 1) {
            return conflict('STUDY_STATE');
          }
        }
        // the doctor of the visit sees "New scan report" until they open it
        const visit = await tx.radiologyStudy.findFirst({
          where: { id: studyId, tenantId: actor.tenantId },
          select: { visit: { select: { doctorProfileId: true } } },
        });
        // a walk-in scan has no doctor to tell: the report goes to the patient only
        if (visit && visit.visit.doctorProfileId) {
          await tx.radiologyReportNotice.create({
            data: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              reportId: created.id,
              studyId,
              doctorProfileId: visit.visit.doctorProfileId,
            },
          });
        }
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            branchId: actor.branchId,
            action: mode === 'FIRST' ? RADIOLOGY_AUDIT.reportUpload : RADIOLOGY_AUDIT.reportReplace,
            entityType: 'radiology_study',
            entityId: studyId,
            // version, kind and size only: never the file name, the typed text or the content
            metadata: {
              version: last + 1,
              format: payload.format,
              ...(payload.sizeBytes === null ? {} : { sizeBytes: payload.sizeBytes }),
            },
          },
        });
        return { report: reportView(created), studyStatus: 'REPORTED' };
      });
    } catch (error) {
      if (isUniqueViolation(error) || String(error).includes('radiology:')) {
        // a rule of the database refused the change because another request got there first
        return conflict('REPORT_CHANGED');
      }
      throw error;
    }
  }

  /** The scan of the active branch; with `scoped` a doctor gets only the scans of their own visits. */
  private async requireStudy(tx: TenantTx, actor: RadiologyActor, studyId: string, scoped = false) {
    let visit: { doctorProfileId: string } | undefined;
    if (scoped) {
      const only = scopeFilter(await studyScope(tx, this.access, actor));
      if (!only) {
        return notFound();
      }
      visit = only.visit;
    }
    const study = await tx.radiologyStudy.findFirst({
      where: {
        id: studyId,
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        ...(visit ? { visit } : {}),
      },
      select: { id: true, status: true },
    });
    return study ?? notFound();
  }

  private requireStep(status: string, mode: 'FIRST' | 'REPLACE'): void {
    if (mode === 'FIRST') {
      if (status === 'REPORTED') {
        return conflict('REPORT_EXISTS');
      }
      if (status !== 'DONE') {
        return conflict('STUDY_NOT_DONE');
      }
      return;
    }
    if (status === 'DONE') {
      return conflict('NO_REPORT_YET');
    }
    if (status !== 'REPORTED') {
      return conflict('STUDY_NOT_DONE');
    }
  }
}
