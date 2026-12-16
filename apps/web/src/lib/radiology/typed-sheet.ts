import { radiologyReportPrintConfig } from '@/config/radiology-reports';
import { clinicalSheetConfig } from '@/config/print';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { ageDisplay, formatDateOnly, genderLabel } from '@/lib/patients/format';
import type { ClinicalSheetData } from '@/lib/print/clinical-sheet';
import type { EffectivePrintValue } from '@/lib/print-values/types';
import type { TypedReportData } from './types';

const copy = staffCopy.radiology.typedPrint;

const valueText = (values: readonly EffectivePrintValue[], code: string): string =>
  values.find((v) => v.key === code)?.text.trim() ?? '';

/**
 * A typed report as the flowing sheet the other clinical documents print on: the hospital's letterhead (name, logo,
 * address, contact and footer line from its own print values), the radiologist in the doctor's place, the patient line,
 * then the scan, Findings and Impression. A4 portrait. A report with more than one version says it was amended.
 */
export function buildRadiologyReportSheet(input: {
  data: TypedReportData;
  hospitalName: string;
  logoId: string | null;
  values: readonly EffectivePrintValue[];
}): ClinicalSheetData {
  const { data } = input;
  const p = data.patient;
  return {
    hospitalName: input.hospitalName,
    logoId: input.logoId,
    addressLine: valueText(input.values, clinicalSheetConfig.valueCodes.address),
    contactLine: valueText(input.values, clinicalSheetConfig.valueCodes.contact),
    footerLine: valueText(input.values, clinicalSheetConfig.valueCodes.footer),
    doctor: {
      name: data.radiologistName,
      qualifications: '',
      department: copy.department,
      registrationNo: '',
    },
    patient: {
      name: p.name,
      age: p.ageYears === null ? '' : ageDisplay({ ageYears: p.ageYears, age: p.age }),
      gender: p.gender ? genderLabel(p.gender) : '',
      uhid: p.uhid,
      date: formatDateOnly(data.visitDate),
      token: '',
    },
    amended: data.report.version > 1,
    sections: [
      {
        key: 'scan',
        heading: copy.scanHeading,
        content: {
          kind: 'lines',
          lines: [
            fill(copy.scanLine, {
              scan: data.scan.name,
              date: data.scan.doneAt ? formatDateOnly(data.scan.doneAt) : '',
            }),
            fill(copy.referredBy, {
              doctor: data.doctorName ?? staffCopy.investigations.scanOrder.walkIn,
            }),
          ],
        },
      },
      {
        key: 'findings',
        heading: copy.findings,
        content: { kind: 'text', text: data.report.findings },
      },
      {
        key: 'impression',
        heading: copy.impression,
        content: { kind: 'text', text: data.report.impression },
      },
    ],
    instructions: '',
    signatureImageId: null,
    signatureName: data.radiologistName,
    paper: {
      widthMm: radiologyReportPrintConfig.paperMm.width,
      heightMm: radiologyReportPrintConfig.paperMm.height,
    },
  };
}
