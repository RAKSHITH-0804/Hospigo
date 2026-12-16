import { Inject, Injectable } from '@nestjs/common';
import { TenantDb } from '../../database/tenant-db';
import { AccessService } from '../access/access.service';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import {
  REPORT_FORMATS,
  TYPED_REPORT,
  type ReportFormat,
} from '../radiology-core/radiology.config';
import { STORAGE_SERVICE, StorageService } from '../storage/storage.service';
import { loadReportContent } from './radiology-report-data';
import { RadiologyReportPdfService } from './radiology-report-pdf.service';

/**
 * The file that goes to the patient with a report message. It is not an opening (the log of who looked at the report is not
 * written); the send itself is recorded by the delivery service. Kept apart from the reports service so the two do not
 * depend on each other.
 */
@Injectable()
export class RadiologySendFileService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly access: AccessService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    private readonly pdf: RadiologyReportPdfService,
  ) {}

  /**
   * The file to send to the patient (an uploaded file as stored, a typed report as its PDF). It is not an opening: nothing
   * is written to the log of who looked at the report (the send itself is recorded by the sender). Null when it cannot be
   * read, so the caller can still send the text.
   */
  async fileFor(
    actor: RadiologyActor,
    reportId: string,
  ): Promise<{ filename: string; contentType: string; bytes: Buffer } | null> {
    const found = await this.tenantDb.withTenant(async (tx) => {
      const row = await tx.radiologyReport.findFirst({
        where: { id: reportId, tenantId: actor.tenantId, branchId: actor.branchId },
        select: { id: true, version: true, format: true, storageKey: true, contentType: true },
      });
      if (!row) {
        return null;
      }
      const content =
        row.format === 'TYPED' ? await loadReportContent(tx, this.access, actor, row.id) : null;
      return { row, content };
    });
    if (!found) {
      return null;
    }
    const { row, content } = found;
    if (row.format === 'TYPED') {
      if (!content) {
        return null;
      }
      return {
        filename: `radiology-report-v${row.version}.${TYPED_REPORT.extension}`,
        contentType: TYPED_REPORT.contentType,
        bytes: await this.pdf.build(actor, content),
      };
    }
    if (!row.storageKey || !row.contentType) {
      return null;
    }
    const format = REPORT_FORMATS[row.format as ReportFormat];
    if (!format) {
      return null;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of await this.storage.get(actor.tenantId, row.storageKey)) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
    }
    return {
      filename: `radiology-report-v${row.version}.${format.extension}`,
      contentType: row.contentType,
      bytes: Buffer.concat(chunks),
    };
  }
}
