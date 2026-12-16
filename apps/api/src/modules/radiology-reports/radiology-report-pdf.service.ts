import { Injectable, Logger } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { TenantDb } from '../../database/tenant-db';
import { ImagesService } from '../images/images.service';
import type { RadiologyActor } from '../radiology-core/radiology-actor';
import { PrintValuesService } from '../print-templates/print-values.service';
import { REPORT_PDF as P } from './radiology-report-pdf.config';
import type { ReportContent } from './radiology-report-data';

/** What the top and bottom of the page say: the hospital's own words and picture. */
export type Letterhead = {
  hospitalName: string;
  address: string;
  contact: string;
  footer: string;
  /** PNG or JPEG bytes, or null when the hospital has no logo or it cannot be drawn. */
  logo: Buffer | null;
};

/** The standard PDF fonts draw Western characters only: anything else is shown as "?" instead of as garbage. */
const EXTRA_DRAWABLE = new Set([
  0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x20ac,
]);
export function drawable(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    out += code <= 0xff || EXTRA_DRAWABLE.has(code) ? ch : '?';
  }
  return out;
}

function ageText(c: ReportContent): string {
  const a = c.patient.age;
  if (!a) {
    return '';
  }
  if (a.years >= 1) {
    return `${a.years} ${P.ageUnits.years}`;
  }
  if (a.months >= 1) {
    return `${a.months} ${P.ageUnits.months}`;
  }
  return `${a.days} ${P.ageUnits.days}`;
}

const genderText = (g: string | null): string => (g ? (P.genders[g] ?? g) : '');

function dateText(d: Date | string): string {
  const date = typeof d === 'string' ? new Date(`${d}T00:00:00Z`) : d;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * Draws one typed report on A4: the hospital's letterhead, the patient and scan lines, Findings, Impression, the radiologist,
 * and the footer note with the page number. Pure: the bytes come back, nothing is written anywhere.
 */
export function renderReportPdf(c: ReportContent, head: Letterhead): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: [P.page.width, P.page.height],
      margins: {
        top: P.marginPt,
        left: P.marginPt,
        right: P.marginPt,
        bottom: P.marginPt + 22,
      },
      bufferPages: true,
      info: { Title: P.labels.title },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    const left = P.marginPt;
    const width = P.page.width - P.marginPt * 2;
    const S = P.sizesPt;

    // ---- letterhead
    const top = doc.y;
    let textLeft = left;
    if (head.logo) {
      try {
        doc.image(head.logo, left, top, {
          fit: [P.logoBoxPt.width, P.logoBoxPt.height],
        });
        textLeft = left + P.logoBoxPt.width + 14;
      } catch {
        // a picture that cannot be drawn is left out; the page still prints
      }
    }
    const textWidth = left + width - textLeft;
    doc.font(P.fonts.bold).fontSize(S.hospital).fillColor('#000000');
    doc.text(drawable(head.hospitalName), textLeft, top, { width: textWidth });
    doc.font(P.fonts.regular).fontSize(S.letterhead).fillColor(P.muted);
    for (const line of [head.address, head.contact]) {
      if (line.trim()) {
        doc.text(drawable(line), textLeft, doc.y, { width: textWidth });
      }
    }
    doc.y = Math.max(doc.y, top + (head.logo ? P.logoBoxPt.height : 0)) + 8;
    doc
      .moveTo(left, doc.y)
      .lineTo(left + width, doc.y)
      .strokeColor(P.rule)
      .lineWidth(1)
      .stroke();
    doc.y += 12;

    // ---- title
    doc.font(P.fonts.bold).fontSize(S.title).fillColor('#000000');
    doc.text(P.labels.title.toUpperCase(), left, doc.y, { width, align: 'center' });
    doc.y += 10;

    // ---- patient and scan lines (two columns)
    const colWidth = width / 2 - 6;
    const pair = (label: string, value: string, x: number, y: number): number => {
      doc.font(P.fonts.regular).fontSize(S.label).fillColor(P.muted);
      doc.text(`${label}: `, x, y, { continued: true, width: colWidth });
      doc.font(P.fonts.bold).fillColor('#000000').text(drawable(value), { width: colWidth });
      return doc.y;
    };
    const ageSex = [ageText(c), genderText(c.patient.gender)].filter(Boolean).join(' / ');
    const rowTop = doc.y;
    const leftEnd = pair(P.labels.patient, c.patient.name, left, rowTop);
    const rightEnd = pair(P.labels.uhid, c.patient.uhid, left + width / 2 + 6, rowTop);
    let y = Math.max(leftEnd, rightEnd) + 3;
    const a = pair(P.labels.ageSex, ageSex, left, y);
    const b = pair(P.labels.visitDate, dateText(c.visitDate), left + width / 2 + 6, y);
    y = Math.max(a, b) + 3;
    const c1 = pair(P.labels.referredBy, c.doctorName ?? P.labels.walkIn, left, y);
    const scanName = c.scan.name;
    const c2 = pair(P.labels.scan, scanName, left + width / 2 + 6, y);
    y = Math.max(c1, c2) + 3;
    if (c.scan.doneAt) {
      y = pair(P.labels.scanDone, dateText(c.scan.doneAt), left + width / 2 + 6, y);
    }
    doc.y = y + 6;
    doc
      .moveTo(left, doc.y)
      .lineTo(left + width, doc.y)
      .strokeColor(P.rule)
      .stroke();
    doc.y += 12;

    // ---- the text
    const block = (heading: string, body: string) => {
      doc.font(P.fonts.bold).fontSize(S.heading).fillColor('#000000');
      doc.text(heading.toUpperCase(), left, doc.y, { width });
      doc.moveDown(0.3);
      doc.font(P.fonts.regular).fontSize(S.body).fillColor('#000000');
      doc.text(drawable(body), left, doc.y, { width, lineGap: P.lineGapPt, align: 'left' });
      doc.moveDown(1);
    };
    block(P.labels.findings, c.report.findings ?? '');
    block(P.labels.impression, c.report.impression ?? '');

    // ---- the radiologist
    doc.font(P.fonts.regular).fontSize(S.label).fillColor(P.muted);
    doc.text(`${P.labels.reportedBy}:`, left, doc.y + 6, { width });
    doc.font(P.fonts.bold).fontSize(S.body).fillColor('#000000');
    doc.text(drawable(c.radiologistName), left, doc.y, { width });

    // ---- footer with the page number on every page
    const pages = doc.bufferedPageRange();
    for (let i = pages.start; i < pages.start + pages.count; i += 1) {
      doc.switchToPage(i);
      const bottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const footY = P.page.height - P.marginPt - 8;
      doc.font(P.fonts.regular).fontSize(S.footer).fillColor(P.muted);
      const note = head.footer.trim();
      if (note) {
        doc.text(drawable(note), left, footY - 12, { width, align: 'center', lineBreak: false });
      }
      doc.text(
        `${P.labels.version} ${c.report.version}  |  ${P.labels.page} ${i - pages.start + 1} ${P.labels.of} ${pages.count}`,
        left,
        footY,
        { width, align: 'center', lineBreak: false },
      );
      doc.page.margins.bottom = bottom;
    }
    doc.end();
  });
}

/**
 * The PDF of a typed report for a person who is already allowed to see it (the caller has checked that). The hospital's
 * letterhead is read from its own print values and logo.
 */
@Injectable()
export class RadiologyReportPdfService {
  private readonly logger = new Logger(RadiologyReportPdfService.name);

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly printValues: PrintValuesService,
    private readonly images: ImagesService,
  ) {}

  async build(actor: RadiologyActor, content: ReportContent): Promise<Buffer> {
    return renderReportPdf(content, await this.letterhead(actor));
  }

  async letterhead(actor: RadiologyActor): Promise<Letterhead> {
    const [values, hospitalName, logo] = await Promise.all([
      this.printValues.effective(actor),
      this.tenantDb.withTenant(async (tx) => {
        const h = await tx.hospital.findFirst({
          where: { id: actor.tenantId },
          select: { name: true },
        });
        return h?.name ?? '';
      }),
      this.logo(actor),
    ]);
    const text = (key: string): string =>
      values.items.find((v) => v.key === key)?.text.trim() ?? '';
    return {
      hospitalName,
      address: text(P.valueKeys.address),
      contact: text(P.valueKeys.contact),
      footer: text(P.valueKeys.footer),
      logo,
    };
  }

  private async logo(actor: RadiologyActor): Promise<Buffer | null> {
    try {
      const meta = await this.tenantDb.withTenant((tx) =>
        this.images.current(tx, actor.tenantId, 'HOSPITAL_LOGO', null),
      );
      if (!meta || !(P.drawableLogoTypes as readonly string[]).includes(meta.contentType)) {
        return null;
      }
      const opened = await this.images.open(actor, meta.id);
      const chunks: Buffer[] = [];
      for await (const chunk of opened.stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
      }
      return Buffer.concat(chunks);
    } catch (error) {
      this.logger.warn(`the hospital logo could not be read for a report PDF: ${String(error)}`);
      return null;
    }
  }
}
