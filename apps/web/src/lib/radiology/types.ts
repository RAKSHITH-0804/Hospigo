/** Radiology (R0 to R2): the shapes of the API answers and the paths of the route handlers. No UI text here. */

import type { BillView } from '@/lib/opd/types';

/** Paths on the API (called from the server pages). */
export const API_RADIOLOGY_HOME = '/radiology/home';
export const API_RADIOLOGY_PENDING = '/radiology/orders/pending';
export const API_RADIOLOGY_SCANS = '/radiology/scans';
export const API_RADIOLOGY_CONSUMABLES = '/radiology/consumables';
export const API_RADIOLOGY_BILLS = '/radiology/bills';
export const API_RADIOLOGY_PAYMENT_MODES = '/radiology/payment-modes';
export const API_RADIOLOGY_STUDIES = '/radiology/studies';
export const apiRadiologyBillPrintData = (id: string) =>
  `${API_RADIOLOGY_BILLS}/${encodeURIComponent(id)}/print-data`;

/** Paths of our own route handlers (called from the browser). */
export const RADIOLOGY_ROUTES = {
  pending: '/api/staff/radiology/orders/pending',
  scans: '/api/staff/radiology/scans',
  consumables: '/api/staff/radiology/consumables',
  bills: '/api/staff/radiology/bills',
  studies: '/api/staff/radiology/studies',
  reports: '/api/staff/radiology/reports',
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

export type RadiologyBillRow = {
  id: string;
  billNumber: string;
  billDate: string;
  createdAt: string;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  patient: { id: string; uhid: string; name: string };
  scans: RadiologyScanBrief[];
  /** True once a scan of the bill is done: a refund is refused from then on. */
  refundBlocked: boolean;
};

export type RadiologyBillsResponse = {
  items: RadiologyBillRow[];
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

export type RadiologyPrintData = {
  duplicate: boolean;
  bill: BillView;
  patient: { id: string; uhid: string; name: string; gender: string | null };
  doctorName: string;
  scans: RadiologyScanBrief[];
  refundBlocked: boolean;
};

// ------------------------------------------------------------------------------------- R4: scan work

export type StudyStatus = 'BILLED' | 'IN_PROGRESS' | 'DONE' | 'REPORTED';

export type StudyRow = {
  id: string;
  code: string;
  name: string;
  modality: string | null;
  status: StudyStatus;
  contrastPossible: boolean;
  contrastUsed: boolean | null;
  createdAt: string;
  startedAt: string | null;
  doneAt: string | null;
  reportedAt: string | null;
  patient: { id: string; uhid: string; name: string; gender: string | null };
  doctorName: string;
  technicianName: string | null;
  consentRecorded: boolean;
  report: { id: string; version: number; format: string } | null;
};

export type StudiesResponse = { items: StudyRow[]; total: number; page: number; pageSize: number };

export type StudyDetail = StudyRow & {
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
export type ReportSavedResponse = { report: ReportVersion; studyStatus: string };

/** The address a report opens at: the browser sends only its cookie, the token is added by the route. */
export const radiologyReportFileHref = (id: string): string =>
  `/api/staff/radiology/reports/${encodeURIComponent(id)}/file`;
