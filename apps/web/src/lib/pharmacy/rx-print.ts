import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { ageDisplay, formatDateOnly, genderLabel } from '@/lib/patients/format';
import type { PrintItem } from '@/lib/print/types';

/**
 * The pharmacy copy of a prescription: the same document as the OPD prescription (the hospital's PRESCRIPTION
 * template), made from the pharmacy print data. Each value has the key of the template field of the same name.
 * A line the pharmacy has dealt with carries its state in words (Bought outside, Not taken, Given).
 */

export type RxPrintData = {
  consultationId: string;
  status: string;
  amended: boolean;
  visitDate: string;
  token: string | null;
  patient: {
    name: string;
    uhid: string;
    gender: string | null;
    ageYears: number | null;
    age: { years: number; months: number; days: number } | null;
    dobIsEstimated: boolean;
  };
  doctor: {
    printName: string;
    department: string | null;
    qualifications: string | null;
    speciality: string | null;
    registrationNo: string | null;
    signatureImageId: string | null;
  };
  lines: Array<{
    lineNo: number;
    medicineName: string;
    dose: string;
    frequency: string;
    duration: string;
    instructions: string | null;
    state: string;
  }>;
};

const L = staffCopy.print.fields;
const printCopy = staffCopy.print.prescription;
const stateWords = staffCopy.pharmacy.rx.lineStatus;

const text = (key: string, value: string | null | undefined): PrintItem => ({
  key,
  label: L[key] ?? key,
  text: value?.trim() ?? '',
});

export function rxPrescriptionItems(input: {
  hospitalName: string;
  data: RxPrintData;
}): PrintItem[] {
  const { data } = input;
  const { patient, doctor } = data;
  const medicines = [...data.lines]
    .sort((a, b) => a.lineNo - b.lineNo)
    .map((row, index) => {
      const base = fill(printCopy.medicineLine, {
        name: row.medicineName,
        dose: row.dose,
        frequency: row.frequency,
        duration: row.duration,
      });
      const withNote = row.instructions ? `${base} (${row.instructions})` : base;
      const word = row.state !== 'PENDING' ? stateWords[row.state] : undefined;
      return `${index + 1}. ${word ? `${withNote} [${word}]` : withNote}`;
    });
  return [
    text('hospitalName', input.hospitalName),
    text('patientName', patient.name),
    text('uhid', patient.uhid),
    text('age', patient.ageYears === null ? '' : ageDisplay(patient)),
    text('gender', patient.gender ? genderLabel(patient.gender) : ''),
    text('visitDate', formatDateOnly(data.visitDate)),
    text('token', data.token),
    text('doctorName', doctor.printName),
    text('doctorDepartment', doctor.department),
    text('doctorQualifications', doctor.qualifications),
    text('doctorSpeciality', doctor.speciality),
    text('doctorRegistrationNo', doctor.registrationNo),
    // the signature or stamp is a picture box (slot SIGNATURE); this text value stays empty
    text('doctorSignature', ''),
    { key: 'medicines', label: L.medicines ?? 'medicines', lines: medicines },
    text('amendedMark', data.amended ? printCopy.amended : ''),
  ];
}
