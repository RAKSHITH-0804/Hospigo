/**
 * Inpatient (IPD) words. Each entry here is a term a hospital may rename in the Indigo console (they are
 * part of `terms.keys` in core.ts). These are kinds of thing, never a hospital's own ward or room names:
 * those are data of the hospital.
 */
export const ipdTermKeys: Readonly<Record<string, string>> = {
  inpatient: 'Inpatient',
  inpatients: 'Inpatients',
  admission: 'Admission',
  ipNumber: 'IP number',
  discharge: 'Discharge',
  dischargeRequest: 'Discharge request',
  dischargeSummary: 'Discharge summary',
  outcome: 'Outcome',
  bed: 'Bed',
  bedBoard: 'Bed board',
  bedTransfer: 'Bed transfer',
  ward: 'Ward',
  wards: 'Wards',
  room: 'Room',
  roomCategory: 'Room category',
  roomRent: 'Room rent',
  deposit: 'Deposit',
  depositAlert: 'Deposit alert',
  finalBill: 'Final bill',
  insurer: 'Insurer',
  insurerDue: 'Insurer due',
  patientPart: 'Patient part',
  consultant: 'Consultant',
  consultantVisit: 'Consultant visit',
  dutyDoctor: 'Duty doctor',
  dutyDoctorFee: 'Duty doctor fee',
  nursingCharge: 'Nursing charge',
  procedure: 'Procedure',
  tally: 'Tally',
  indent: 'Indent',
  wardStock: 'Ward stock',
  caseSheet: 'Case sheet',
};
