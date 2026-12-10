import { clinicalSheetConfig } from '@/config/print';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import type { ConsultationResponse, VitalsResponse } from '@/lib/opd/clinical-types';
import { hasWriting, type InkColumn, type InkDoc } from '@/lib/opd/ink';
import type { VisitTestsResponse } from '@/lib/opd/tests-types';
import { ageDisplay, formatDateOnly, genderLabel } from '@/lib/patients/format';
import type { EffectivePrintValue } from '@/lib/print-values/types';
import type { PrintTemplate } from './types';

const sheetCopy = staffCopy.print.clinicalSheet;
const reportCopy = staffCopy.print.patientReport;

/** What one section of the page holds. Handwriting prints exactly as written; typed text prints as text. */
export type SheetContent =
  | { kind: 'text'; text: string }
  | { kind: 'ink'; doc: InkDoc }
  | { kind: 'lines'; lines: string[] }
  | { kind: 'medicines'; rows: MedicineRow[] };

export type MedicineRow = {
  no: number;
  name: string;
  dose: string;
  frequency: string;
  days: string;
};

export type SheetSection = { key: string; heading: string; content: SheetContent };

export type ClinicalSheetData = {
  hospitalName: string;
  logoId: string | null;
  addressLine: string;
  contactLine: string;
  footerLine: string;
  doctor: {
    name: string;
    qualifications: string;
    department: string;
    registrationNo: string;
  };
  patient: { name: string; age: string; gender: string; uhid: string; date: string; token: string };
  amended: boolean;
  /** Only sections that have something to say: an empty one is left out, with no gap. */
  sections: SheetSection[];
  /** The prescription: the "Instructions" line under the medicines. */
  instructions: string;
  signatureImageId: string | null;
  signatureName: string;
  paper: { widthMm: number; heightMm: number };
};

type Common = {
  consultation: ConsultationResponse;
  hospitalName: string;
  logoId: string | null;
  values: readonly EffectivePrintValue[];
  template: Pick<PrintTemplate, 'pageWidthMm' | 'pageHeightMm'> | null;
  amended: boolean;
};

const valueText = (values: readonly EffectivePrintValue[], code: string): string =>
  values.find((v) => v.key === code)?.text.trim() ?? '';

/** The paper: the hospital's template for the document, else A5. */
export function paperOf(template: Common['template']): { widthMm: number; heightMm: number } {
  return template
    ? { widthMm: template.pageWidthMm, heightMm: template.pageHeightMm }
    : {
        widthMm: clinicalSheetConfig.fallbackPaperMm.width,
        heightMm: clinicalSheetConfig.fallbackPaperMm.height,
      };
}

export function flowPageRule(paper: { widthMm: number; heightMm: number }): string {
  return `@page { size: ${paper.widthMm}mm ${paper.heightMm}mm; margin: ${clinicalSheetConfig.pageMarginMm}mm; }`;
}

/** Dose, frequency and days are numbers in the editor: "3" is "3 times a day", "10" is "10 days". Anything else prints as typed. */
const isNumber = (v: string): boolean => /^\d+([.,]\d+)?$/.test(v.trim());
const frequencyText = (v: string): string =>
  isNumber(v) ? fill(sheetCopy.timesADay, { n: v.trim() }) : v;
const daysText = (v: string): string =>
  isNumber(v) ? fill(sheetCopy.daysUnit, { n: v.trim() }) : v;

function medicinesOf(c: ConsultationResponse): MedicineRow[] {
  return [...c.prescription]
    .sort((a, b) => a.lineNo - b.lineNo)
    .map((row, index) => ({
      no: index + 1,
      name: row.medicineName,
      dose: row.dose,
      frequency: frequencyText(row.frequency),
      days: daysText(row.duration),
    }));
}

/** The instructions the doctor gave on the medicine rows: once when they are all the same, else per medicine. */
function instructionsOf(c: ConsultationResponse): string {
  const rows = c.prescription.filter((r) => (r.instructions ?? '').trim() !== '');
  const distinct = [...new Set(rows.map((r) => (r.instructions as string).trim()))];
  if (distinct.length <= 1) {
    return distinct[0] ?? '';
  }
  return rows.map((r) => `${r.medicineName}: ${(r.instructions as string).trim()}`).join(' · ');
}

function header(input: Common): Omit<ClinicalSheetData, 'sections' | 'instructions'> {
  const { visit, doctorDetails: doctor } = input.consultation;
  const name = doctor.printName || visit.doctor.name;
  return {
    hospitalName: input.hospitalName,
    logoId: input.logoId,
    addressLine: valueText(input.values, clinicalSheetConfig.valueCodes.address),
    contactLine: valueText(input.values, clinicalSheetConfig.valueCodes.contact),
    footerLine: valueText(input.values, clinicalSheetConfig.valueCodes.footer),
    doctor: {
      name,
      qualifications: doctor.qualifications ?? '',
      department: doctor.department ?? doctor.speciality ?? '',
      registrationNo: doctor.registrationNo ?? '',
    },
    patient: {
      name: visit.patient.name,
      age: visit.patient.ageYears === null ? '' : ageDisplay(visit.patient),
      gender: visit.patient.gender ? genderLabel(visit.patient.gender) : '',
      uhid: visit.patient.uhid,
      date: formatDateOnly(visit.visitDate),
      token: visit.token?.label ?? '',
    },
    amended: input.amended,
    signatureImageId: doctor.signatureImageId,
    signatureName: name,
    paper: paperOf(input.template),
  };
}

/**
 * One block of the note. Written with the pen: the handwriting prints, exactly as written. Typed: the text prints.
 * Nothing at all: no section (and no gap).
 */
function noteBlock(
  c: ConsultationResponse,
  column: InkColumn,
  heading: string,
  key: string,
  fallbackText = '',
): SheetSection | null {
  const ink = c.ink?.[column];
  if (ink?.source === 'PEN' && hasWriting(ink.strokes)) {
    return { key, heading, content: { kind: 'ink', doc: ink.strokes as InkDoc } };
  }
  const typed = (c.consultation?.[column] ?? '').trim();
  const text = typed !== '' ? typed : fallbackText.trim();
  return text === '' ? null : { key, heading, content: { kind: 'text', text } };
}

/** The reception line (who noted it and what), used for Symptoms only when the doctor wrote nothing. */
export function receptionLine(c: ConsultationResponse): string {
  const { receptionSymptoms, receptionistName } = c.visit;
  if (!receptionSymptoms) {
    return '';
  }
  return receptionistName
    ? fill(staffCopy.opd.clinical.consult.receptionLine, {
        name: receptionistName,
        text: receptionSymptoms,
      })
    : receptionSymptoms;
}

function vitalsLines(vitals: VitalsResponse | null | undefined): string {
  return (vitals?.fields ?? [])
    .map((f) =>
      fill(sheetCopy.vitalPair, { name: f.name, value: String(f.value), unit: f.unit }).trim(),
    )
    .join(' · ');
}

/** The patient's own copy: everything, in one flowing page. */
export function buildPatientReport(
  input: Common & { vitals: VitalsResponse | null; tests: VisitTestsResponse | null },
): ClinicalSheetData {
  const c = input.consultation;
  const s = reportCopy.sections;
  const vitals = vitalsLines(input.vitals);
  const tests = (input.tests?.orders ?? [])
    .filter((o) => o.status !== 'NOT_TAKEN')
    .map((o) => o.name);
  const medicines = medicinesOf(c);
  const followUp = c.consultation?.followUpDate ? formatDateOnly(c.consultation.followUpDate) : '';
  const sections: Array<SheetSection | null> = [
    vitals ? { key: 'vitals', heading: s.vitals, content: { kind: 'text', text: vitals } } : null,
    noteBlock(c, 'complaints', s.symptoms, 'symptoms', receptionLine(c)),
    noteBlock(c, 'diagnosis', s.diagnosis, 'diagnosis'),
    tests.length > 0
      ? { key: 'tests', heading: s.tests, content: { kind: 'lines', lines: tests } }
      : null,
    medicines.length > 0
      ? { key: 'medicines', heading: s.medicines, content: { kind: 'medicines', rows: medicines } }
      : null,
    noteBlock(c, 'advice', s.advice, 'advice'),
    followUp
      ? { key: 'followUp', heading: s.followUp, content: { kind: 'text', text: followUp } }
      : null,
  ];
  return {
    ...header(input),
    sections: sections.filter((x): x is SheetSection => x !== null),
    instructions: '',
  };
}

/** The slim prescription for the pharmacy: header, doctor, patient, the medicines, instructions, signature. */
export function buildPrescription(input: Common): ClinicalSheetData {
  const medicines = medicinesOf(input.consultation);
  return {
    ...header(input),
    sections:
      medicines.length > 0
        ? [{ key: 'medicines', heading: '', content: { kind: 'medicines', rows: medicines } }]
        : [],
    instructions: instructionsOf(input.consultation),
  };
}
