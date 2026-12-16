import { buildRadiologyReportSheet } from './typed-sheet';
import type { TypedReportData } from './types';

const data = (over: Partial<TypedReportData['report']> = {}): TypedReportData => ({
  report: {
    id: 'r1',
    version: 1,
    isCurrent: true,
    createdAt: '2026-12-16T06:00:00.000Z',
    findings: 'The lungs are clear.\nNo effusion.',
    impression: 'Normal chest radiograph.',
    reason: null,
    ...over,
  },
  radiologistName: 'Dr. Anitha Rao',
  scan: { name: 'X-ray chest PA view', modality: 'XRAY', doneAt: '2026-12-16T05:20:00.000Z' },
  patient: {
    uhid: 'NMH-000123',
    name: 'Savitha Hegde',
    gender: 'F',
    ageYears: 42,
    age: { years: 42, months: 3, days: 4 },
  },
  doctorName: 'Dr. Vinayak Hegde',
  branchName: 'Hubballi Main',
  visitDate: '2026-12-16',
});

const values = [
  {
    key: 'header_address',
    field: 'value.header_address',
    label: 'Address',
    text: 'Gokul Road, Hubballi',
  },
  {
    key: 'header_contact',
    field: 'value.header_contact',
    label: 'Contact',
    text: 'Phone 0836 2255000',
  },
  { key: 'footer_note', field: 'value.footer_note', label: 'Footer', text: 'Valid with signature' },
];

describe('the typed report as a printable sheet', () => {
  it('uses the hospital letterhead, A4 portrait, the radiologist in the doctor place and the text sections in order', () => {
    const sheet = buildRadiologyReportSheet({
      data: data(),
      hospitalName: 'Nandavana Multispeciality Hospital',
      logoId: 'logo1',
      values,
    });
    expect(sheet).toMatchObject({
      hospitalName: 'Nandavana Multispeciality Hospital',
      logoId: 'logo1',
      addressLine: 'Gokul Road, Hubballi',
      contactLine: 'Phone 0836 2255000',
      footerLine: 'Valid with signature',
      paper: { widthMm: 210, heightMm: 297 },
      signatureName: 'Dr. Anitha Rao',
      amended: false,
      instructions: '',
    });
    expect(sheet.doctor.name).toBe('Dr. Anitha Rao');
    expect(sheet.patient).toMatchObject({ name: 'Savitha Hegde', uhid: 'NMH-000123' });
    expect(sheet.sections.map((s) => s.key)).toEqual(['scan', 'findings', 'impression']);
    expect(sheet.sections[1]!.content).toEqual({
      kind: 'text',
      text: 'The lungs are clear.\nNo effusion.',
    });
    const scan = sheet.sections[0]!.content;
    expect(scan.kind).toBe('lines');
    if (scan.kind === 'lines') {
      expect(scan.lines[0]).toContain('X-ray chest PA view');
      expect(scan.lines[1]).toContain('Dr. Vinayak Hegde');
    }
  });

  it('marks a later version as amended and copes with no values and no logo', () => {
    const sheet = buildRadiologyReportSheet({
      data: data({ version: 3 }),
      hospitalName: 'Hospital',
      logoId: null,
      values: [],
    });
    expect(sheet.amended).toBe(true);
    expect(sheet.logoId).toBeNull();
    expect(sheet.addressLine).toBe('');
    expect(sheet.footerLine).toBe('');
  });
});
