/** Radiology (R0 to R2): the shapes of the API answers and the paths of the route handlers. No UI text here. */

import type { BillView } from '@/lib/opd/types';

/** Paths on the API (called from the server pages). */
export const API_RADIOLOGY_HOME = '/radiology/home';
export const API_RADIOLOGY_PENDING = '/radiology/orders/pending';
export const API_RADIOLOGY_SCANS = '/radiology/scans';
export const API_RADIOLOGY_CONSUMABLES = '/radiology/consumables';
export const API_RADIOLOGY_BILLS = '/radiology/bills';
export const API_RADIOLOGY_STATUS = '/radiology/status';
/** The Investigations page (lab tests and scans together). */
export const API_INVESTIGATIONS_PENDING = '/radiology/investigations/pending';
export const API_INVESTIGATIONS_RECEIPTS = '/radiology/investigations/receipts';
export const apiInvestigationBillPrintData = (id: string) =>
  `/radiology/investigations/bills/${encodeURIComponent(id)}/print-data`;
export const API_RADIOLOGY_PAYMENT_MODES = '/radiology/payment-modes';
export const API_RADIOLOGY_STUDIES = '/radiology/studies';
export const apiRadiologyVisitStudies = (visitId: string) =>
  `/radiology/visits/${encodeURIComponent(visitId)}/studies`;
export const API_RADIOLOGY_SUMMARY = '/radiology/reports/summary';

/** Paths of our own route handlers (called from the browser). */
export const RADIOLOGY_ROUTES = {
  pending: '/api/staff/radiology/orders/pending',
  receptionOrder: '/api/staff/radiology/orders/reception',
  scans: '/api/staff/radiology/scans',
  consumables: '/api/staff/radiology/consumables',
  hubPending: '/api/staff/radiology/investigations/pending',
  hubReceipts: '/api/staff/radiology/investigations/receipts',
  hubBill: (visitId: string) =>
    `/api/staff/radiology/investigations/${encodeURIComponent(visitId)}/bills`,
  studies: '/api/staff/radiology/studies',
  status: '/api/staff/radiology/status',
  reports: '/api/staff/radiology/reports',
  summary: '/api/staff/radiology/reports/summary',
  summaryExport: '/api/staff/radiology/reports/summary/export',
  notices: '/api/staff/radiology/notices',
  settings: '/api/staff/radiology/settings',
  reportPrintData: (reportId: string) =>
    `/api/staff/radiology/reports/${encodeURIComponent(reportId)}/print-data`,
  typedReport: (studyId: string) =>
    `/api/staff/radiology/studies/${encodeURIComponent(studyId)}/report/typed`,
  share: (reportId: string) => `/api/staff/radiology/reports/${encodeURIComponent(reportId)}/share`,
  billScans: (visitId: string) =>
    `/api/staff/radiology/orders/${encodeURIComponent(visitId)}/bills`,
} as const;

export type ConsumableRow = {
  id: string;
  code: string;
  name: string;
  kind: string;
  unit: string;
  onHand: number;
  lowStockLevel: number;
  low: boolean;
  active: boolean;
};

/** Each block is present only when the person may see it (the API leaves the others out). */
export type RadiologyHome = {
  pendingOrders?: { scans: number; visits: number };
  lowStock?: { items: ConsumableRow[] };
  catalogue?: { activeScans: number; modalitiesOn: number };
  /** Paid scans waiting for the technician and for the radiologist (people who work on scans only). */
  work?: { toScan: number; inProgress: number; toReport: number; reportedToday: number };
  /** Today's scans and money: only for the admin (radiology.reports.read). */
  totals?: { range: SummaryRange; totals: SummaryTotals };
};

export type SummaryRange = { from: string; to: string; timezone: string };
export type SummaryTotals = {
  scans: number;
  billedPaise: number;
  refundedPaise: number;
  netPaise: number;
  done: number;
  reported: number;
};

export type PendingScan = {
  id: string;
  chargeItemId: string;
  code: string;
  name: string;
  pricePaise: number | null;
  orderedAt: string;
  modality?: string | null;
};

export type PendingScanVisit = {
  visitId: string;
  visitStatus: string;
  token: string | null;
  patient: { id: string; uhid: string; name: string };
  doctor: { code: string; name: string };
  orders: PendingScan[];
  totalPaise: number;
};

export type PendingScansResponse = { items: PendingScanVisit[] };

export type ModalityFlag = { code: string; enabled: boolean };

export type ScanRow = {
  id: string;
  code: string;
  name: string;
  modality: string;
  active: boolean;
  contrastPossible: boolean;
  preparationNote: string | null;
  pricePaise: number | null;
  priceFrom: string | null;
  nextPricePaise: number | null;
  nextFrom: string | null;
};

export type ScansResponse = {
  items: ScanRow[];
  total: number;
  page: number;
  pageSize: number;
  modalities: ModalityFlag[];
};

export type ScanActiveFilter = '' | 'true' | 'false';

export type ScanInput = {
  code?: string;
  name?: string;
  modality?: string;
  active?: boolean;
  contrastPossible?: boolean;
  preparationNote?: string | null;
  pricePaise?: number;
  priceFrom?: string;
};

export type ConsumablesResponse = {
  items: ConsumableRow[];
  total: number;
  page: number;
  pageSize: number;
};

export type ConsumableInput = {
  code?: string;
  name?: string;
  kind?: string;
  unit?: string;
  lowStockLevel?: number;
  openingQuantity?: number;
  active?: boolean;
};

// ------------------------------------------------------------------------------------------ R3: billing

export type RadiologyScanBrief = {
  id: string;
  code: string;
  name: string;
  modality: string | null;
  status: StudyStatus;
};

/** A bill of the Receipts tab: lab tests, scans or both. */
export type ReceiptRow = {
  id: string;
  visitId: string;
  billNumber: string;
  receiptNumbers: string[];
  createdAt: string;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  patient: { id: string; uhid: string; name: string };
  /** Null for a walk-in (a scan raised at the reception without a doctor). */
  doctorName: string | null;
  /** The names of the lines of the bill. */
  items: string[];
  scans: RadiologyScanBrief[];
  /** True once a scan of the bill is done: a refund is refused from then on. */
  refundBlocked: boolean;
};

export type ReceiptsResponse = {
  items: ReceiptRow[];
  total: number;
  page: number;
  pageSize: number;
};

/** The same as the OPD tests bill answer, with the work items of the scans instead of the orders. */
export type RadiologyBillResponse = {
  replayed: boolean;
  visitId: string;
  bill: BillView;
  scans: RadiologyScanBrief[];
};

/** Everything the printed bill needs (any investigation bill). */
export type InvestigationPrintData = {
  duplicate: boolean;
  bill: BillView;
  patient: {
    id: string;
    uhid: string;
    name: string;
    gender: string | null;
    ageYears: number | null;
    age: { years: number; months: number; days: number } | null;
    dobIsEstimated: boolean;
  };
  /** Null for a walk-in (a scan raised at the reception without a doctor). */
  doctorName: string | null;
  branchName: string;
  visitDate: string;
  scans: RadiologyScanBrief[];
  hasScans: boolean;
  refundBlocked: boolean;
};

// ------------------------------------------------------------------------------------- R4: scan work

export type StudyStatus = 'BILLED' | 'IN_PROGRESS' | 'DONE' | 'REPORTED' | 'NOT_DONE';

export type StudyRow = {
  id: string;
  code: string;
  name: string;
  modality: string | null;
  status: StudyStatus;
  contrastPossible: boolean;
  contrastUsed: boolean | null;
  /** Raised at the reception as an emergency. */
  emergency: boolean;
  createdAt: string;
  startedAt: string | null;
  doneAt: string | null;
  reportedAt: string | null;
  patient: { id: string; uhid: string; name: string; gender: string | null };
  /** Null for a walk-in (a scan raised at the reception without a doctor). */
  doctorName: string | null;
  technicianName: string | null;
  consentRecorded: boolean;
  report: { id: string; version: number; format: string } | null;
  /** Only for an inpatient order: the admission and the bed now (null while waiting for a bed). */
  inpatient?: {
    ipNumber: string;
    bed: { wardName: string; bedNo: number; bedsInWard: number } | null;
  };
};

export type StudiesResponse = { items: StudyRow[]; total: number; page: number; pageSize: number };

/** Whether the current report reached the patient (null while there is no report). */
export type StudyDelivery = { sent: boolean; at: string | null; reason: string | null };

export type StudyDetail = StudyRow & {
  delivery?: StudyDelivery | null;
  usage: Array<{
    consumableId: string;
    name: string;
    kind: string;
    unit: string;
    quantity: number;
  }>;
};

export type StudyUsageLine = { consumableId: string; quantity: number };

export type CompleteStudyResponse = {
  study: StudyRow;
  lowStock: Array<{ id: string; name: string; onHand: number; lowStockLevel: number }>;
};

// --------------------------------------------------------------------------------------- R5: reports

export type ReportVersion = {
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

export type ReportVersionsResponse = { items: ReportVersion[] };

/** What happened to the automatic message to the patient when a report was saved. */
export type ReportDelivery = {
  status:
    | 'SENT'
    | 'FAILED'
    | 'NOT_SENT_NO_PHONE'
    | 'NOT_SENT_NO_SENDER'
    | 'OFF'
    | 'TOO_SOON'
    | 'NOT_CURRENT';
};
export type ReportSavedResponse = {
  report: ReportVersion;
  studyStatus: string;
  delivery?: ReportDelivery;
};

/** A report saved as typed text (Findings and Impression); `reason` is required for an edit (a new version). */
export type TypedReportInput = { findings: string; impression: string; reason?: string };

/** A typed report with everything its letterhead copy shows (the print page and the editor read this). */
export type TypedReportData = {
  report: {
    id: string;
    version: number;
    isCurrent: boolean;
    createdAt: string;
    findings: string;
    impression: string;
    reason: string | null;
  };
  radiologistName: string;
  scan: { name: string; modality: string | null; doneAt: string | null };
  patient: {
    uhid: string;
    name: string;
    gender: string | null;
    ageYears: number | null;
    age: { years: number; months: number; days: number } | null;
  };
  /** Null for a walk-in (a scan raised at the reception without a doctor). */
  doctorName: string | null;
  branchName: string;
  visitDate: string;
};

/** The format that opens in the browser: a PDF file, and a typed report (made into a PDF by the server). */
export const reportOpensInBrowser = (format: string): boolean =>
  format === 'PDF' || format === 'TYPED';

export const API_RADIOLOGY_NOTICES = '/radiology/notices';
export const API_RADIOLOGY_SETTINGS = '/radiology/settings';
export const apiRadiologyReportPrintData = (reportId: string) =>
  `/radiology/reports/${encodeURIComponent(reportId)}/print-data`;

/** The doctor's unseen "New scan report" notices. */
export type ReportNotices = {
  count: number;
  visits: Array<{ visitId: string; reports: number }>;
  /** The reports of inpatient orders, which open from the patient's file. */
  admissions?: Array<{ admissionId: string; ipNumber: string; reports: number }>;
  /** Instead of that, for a doctor who may not open inpatient files. */
  ownFiles?: Array<{ reportId: string; name: string; ipNumber: string }>;
};

/** The hospital's Radiology settings. */
export type RadiologySettings = {
  autoSend: boolean;
  /** Whether Indigo has set up the hospital's own WhatsApp number (a status only). */
  whatsapp: { channel: 'WHATSAPP'; state: 'NOT_SET_UP' | 'ON' | 'OFF'; endsWith: string | null };
};

/** One scan on the reception's read-only status list. */
export type ScanStatusRow = {
  id: string;
  visitId: string;
  token: string | null;
  patient: { id: string; uhid: string; name: string };
  /** Null for a walk-in (a scan raised at the reception without a doctor). */
  doctorName: string | null;
  scan: string;
  modality: string | null;
  /** Raised at the reception as an emergency. */
  emergency: boolean;
  status: string;
  billedAt: string;
  startedAt: string | null;
  doneAt: string | null;
  reportedAt: string | null;
  report: { id: string; version: number; format: string } | null;
  delivery: { sent: boolean; at: string | null; reason: string | null } | null;
};
export type ScanStatusResponse = {
  items: ScanStatusRow[];
  total: number;
  page: number;
  pageSize: number;
  doctors: Array<{ id: string; name: string }>;
};

/** The address a report opens at: the browser sends only its cookie, the token is added by the route. */
export const radiologyReportFileHref = (id: string): string =>
  `/api/staff/radiology/reports/${encodeURIComponent(id)}/file`;

// ------------------------------------------------------------------------- R6: the doctor and the patient

export type VisitStudy = {
  id: string;
  code: string;
  name: string;
  modality: string | null;
  status: StudyStatus;
  doneAt: string | null;
  reportedAt: string | null;
  report: {
    id: string;
    version: number;
    format: string;
    contentType: string | null;
    sizeBytes: number | null;
    createdAt: string;
    lastSharedAt: string | null;
    /** The doctor's own "New scan report" notice for this report is not seen yet. */
    unseen?: boolean;
  } | null;
};

/** `patientHasPhone` is sent only to a person who may send the report (never the number itself). */
export type VisitStudiesResponse = { patientHasPhone?: boolean; items: VisitStudy[] };

export type ShareReportResponse = {
  id: string;
  reportId: string;
  channel: string;
  status: 'SENT';
  sentAt: string;
};

// ------------------------------------------------------------------------------------ R7: admin totals

export type SummaryResponse = {
  range: SummaryRange;
  totals: SummaryTotals;
  /** Scans of inpatient orders (charged to admissions, not billed); absent when there are none. */
  inpatient?: { scans: number; done: number; reported: number; chargedPaise?: number };
  byModality: Array<{ modality: string; scans: number; billedPaise: number }>;
  topScans: Array<{
    code: string;
    name: string;
    modality: string | null;
    scans: number;
    billedPaise: number;
  }>;
  turnaround: {
    sampleSize: number;
    billedToDoneMinutes: number | null;
    doneToReportedMinutes: number | null;
  };
  waiting: { toScan: number; inProgress: number; toReport: number };
  lowStock: ConsumableRow[];
};

/** A scan raised at the reception without a consultation (another day, or an emergency). */
export type ReceptionOrderBody = {
  patientId: string;
  chargeItemIds: string[];
  /** Empty for a walk-in (no doctor; the report goes to the patient only). */
  referredByDoctorProfileId?: string;
  emergency: boolean;
  idempotencyKey: string;
};
export type ReceptionOrderResponse = { replayed: boolean; visitId: string };

// ------------------------------------------------------------------------------------ patient page: Reports tab

export const apiRadiologyPatientReports = (patientId: string) =>
  `/radiology/patients/${encodeURIComponent(patientId)}/reports`;

/** One scan of the patient with its current report (the Reports tab on the patient page). */
export type PatientReportItem = {
  id: string;
  code: string;
  name: string;
  modality: string | null;
  status: StudyStatus;
  emergency: boolean;
  orderedAt: string;
  reportedAt: string | null;
  /** Empty for a walk-in scan ordered at the reception with no referring doctor. */
  doctorName: string | null;
  orderType: string;
  report: {
    id: string;
    version: number;
    format: string;
    contentType: string | null;
    sizeBytes: number | null;
    createdAt: string;
  } | null;
};

export type PatientReportsResponse = {
  items: PatientReportItem[];
  total: number;
  page: number;
  pageSize: number;
};

/** What the record page knows about the Reports tab: the tab is absent, or loaded, or refused, or failed. */
export type PatientReportsTabData =
  | { status: 'ok'; data: PatientReportsResponse }
  | { status: 'noAccess' }
  | { status: 'error'; message: string };
