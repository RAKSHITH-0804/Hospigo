import { createHash, randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import { STORAGE_SERVICE, StorageService } from '../storage/storage.service';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { conflict, invalid, notFound } from '../radiology-core/radiology-errors';
import { scopeFilter, studyScope } from '../radiology-core/radiology-scope';
import {
  RADIOLOGY_AUDIT,
  RADIOLOGY_CONFIG as C,
  REPORT_FORMATS,
  type ReportFormat,
} from '../radiology-core/radiology.config';
import { inspectReportFile, ReportFileError } from './report-file';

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
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The first report of a scan. */
  upload(actor: RadiologyActor, studyId: string, file: UploadedFile) {
    return this.save(actor, studyId, file, null, 'FIRST');
  }

  /** A new version of the report; older versions are kept. The reason is written down. */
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
    return this.save(actor, studyId, file, text, 'REPLACE');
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

  /** Opens a report for reading; the opening is logged in the same transaction. */
  async open(actor: RadiologyActor, reportId: string) {
    const opened = await this.tenantDb.withTenant(async (tx) => {
      // a doctor opens only the reports of their own visits; anything else answers as if it did not exist
      const scope = await studyScope(tx, this.access, actor);
      const only = scopeFilter(scope);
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
      if (!row || !row.storageKey || !row.contentType) {
        return notFound();
      }
      const format = row.format as ReportFormat;
      const inline = REPORT_FORMATS[format]?.inline ?? false;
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
      return { row: { ...row, storageKey: row.storageKey, contentType: row.contentType }, inline };
    });
    let stream: Readable;
    try {
      stream = await this.storage.get(actor.tenantId, opened.row.storageKey);
    } catch {
      return notFound();
    }
    return {
      stream,
      contentType: opened.row.contentType,
      sizeBytes: opened.row.sizeBytes,
      sha256: opened.row.sha256,
      inline: opened.inline,
      filename: `radiology-report-v${opened.row.version}.${REPORT_FORMATS[opened.row.format as ReportFormat].extension}`,
    };
  }

  // ------------------------------------------------------------------------------------ the write

  private async save(
    actor: RadiologyActor,
    studyId: string,
    file: UploadedFile,
    reason: string | null,
    mode: 'FIRST' | 'REPLACE',
  ): Promise<{ report: ReportView; studyStatus: string }> {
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
            format: checked.format,
            storageKey: key,
            contentType: checked.contentType,
            originalFilename: checked.displayName,
            sizeBytes: file.buffer.length,
            sha256,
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
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            actorUserId: actor.userId,
            branchId: actor.branchId,
            action: mode === 'FIRST' ? RADIOLOGY_AUDIT.reportUpload : RADIOLOGY_AUDIT.reportReplace,
            entityType: 'radiology_study',
            entityId: studyId,
            // version, kind and size only: never the file name or its content
            metadata: { version: last + 1, format: checked.format, sizeBytes: file.buffer.length },
          },
        });
        return { report: reportView(created), studyStatus: 'REPORTED' };
      });
    } catch (error) {
      // the write failed: the file just stored belongs to no record, so it is taken away again
      await this.storage.delete(actor.tenantId, key).catch((e: unknown) => {
        this.logger.warn(`could not remove an unused report file: ${String(e)}`);
      });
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
