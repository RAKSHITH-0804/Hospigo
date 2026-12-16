import { drawable, renderReportPdf, type Letterhead } from './radiology-report-pdf.service';
import type { ReportContent } from './radiology-report-data';

/** A 1x1 PNG, so the letterhead logo can be drawn without a file. */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const content = (over: Partial<ReportContent['report']> = {}): ReportContent => ({
  report: {
    id: 'r1',
    studyId: 's1',
    version: 2,
    format: 'TYPED',
    isCurrent: true,
    findings: 'The lungs are clear.\nNo pleural effusion.',
    impression: 'Normal chest radiograph.',
    reason: null,
    createdAt: new Date('2026-12-16T10:00:00Z'),
    visitDoctorProfileId: 'd1',
    ...over,
  },
  radiologistName: 'Dr. Anitha Rao',
  scan: { name: 'X-ray chest PA view', modality: 'XRAY', doneAt: new Date('2026-12-16T09:30:00Z') },
  patient: {
    uhid: 'NMH-000123',
    name: 'Savitha Hegde',
    gender: 'FEMALE',
    ageYears: 42,
    age: { years: 42, months: 3, days: 4 },
  },
  doctorName: 'Dr. Vinayak Hegde',
  branchName: 'Hubballi Main',
  visitDate: '2026-12-16',
});

const head = (over: Partial<Letterhead> = {}): Letterhead => ({
  hospitalName: 'Nandavana Multispeciality Hospital',
  address: 'Gokul Road, Hubballi 580030',
  contact: 'Phone 0836 2255000',
  footer: 'Reports are valid only with the radiologist signature.',
  logo: null,
  ...over,
});

const pagesOf = (pdf: Buffer): number => {
  const m = /\/Type \/Pages[\s\S]*?\/Count (\d+)/.exec(pdf.toString('latin1'));
  return m ? Number(m[1]) : 0;
};

describe('the typed report PDF', () => {
  it('draws a real one-page A4 PDF with the letterhead, the text and the radiologist', async () => {
    const pdf = await renderReportPdf(content(), head());
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.subarray(-6).toString()).toContain('%%EOF');
    expect(pagesOf(pdf)).toBe(1);
    // A4 portrait in points
    expect(pdf.toString('latin1')).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
  });

  it('draws the hospital logo when it is a PNG, and still prints when the picture is broken', async () => {
    const withLogo = await renderReportPdf(content(), head({ logo: PNG_1X1 }));
    expect(withLogo.toString('latin1')).toContain('/Subtype /Image');
    const broken = await renderReportPdf(content(), head({ logo: Buffer.from('not a picture') }));
    expect(broken.subarray(0, 5).toString()).toBe('%PDF-');
    expect(broken.toString('latin1')).not.toContain('/Subtype /Image');
  });

  it('flows a very long report over several pages, each with its page number', async () => {
    const long = Array.from({ length: 400 }, (_, i) => `Finding line ${i + 1} of the study.`).join(
      '\n',
    );
    const pdf = await renderReportPdf(content({ findings: long }), head());
    expect(pagesOf(pdf)).toBeGreaterThan(2);
  });

  it('copes with an empty letterhead and with characters the PDF fonts cannot draw', async () => {
    const pdf = await renderReportPdf(
      content({ findings: 'ಶ್ವಾಸಕೋಶ ಸ್ಪಷ್ಟವಾಗಿದೆ – clear', impression: 'Normal ✓' }),
      head({ hospitalName: 'Hospital', address: '', contact: '', footer: '' }),
    );
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(drawable('Ok – fine ✓ ಕ')).toBe('Ok – fine ? ?');
    expect(drawable('Savitha Hegde, 42 ₹')).toBe('Savitha Hegde, 42 ?');
  });
});
