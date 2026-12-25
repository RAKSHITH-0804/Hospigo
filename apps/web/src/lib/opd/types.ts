/** Shapes aligned with docs/reference/api-opd.md (Visits and billing, Step 4a). Money is whole paise. */

export type VisitType = 'NEW' | 'FOLLOW_UP';

/** Every kind of visit the API may return: the two a reception creates, a scan raised without a consultation, and a report review. */
export type VisitKind = VisitType | 'SCAN_ORDER' | 'REPORT_REVIEW';

export type OpdDoctor = {
  id: string;
  code: string;
  name: string;
  department: string | null;
  available: boolean;
  unavailableReason: 'SWITCH_OFF' | 'ON_LEAVE' | null;
  outsideTimings: boolean;
  feeNewPaise: number | null;
  feeFollowUpPaise: number | null;
};

export type OpdDoctorsResponse = { items: OpdDoctor[] };

export type PreviewLine = {
  kind: 'CONSULTATION' | 'REGISTRATION' | 'INVESTIGATION';
  code: string;
  description: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  pricingNote: string | null;
};

export type VisitPreview = {
  visitType: VisitType;
  visitDate: string;
  doctor: { id: string; code: string; name: string };
  lines: PreviewLine[];
  totalPaise: number;
  followUpFree: boolean;
  repeatVisitFree: boolean;
  registrationIncluded: boolean;
  sameDayVisitWithDoctor: boolean;
};

export type BillLineView = PreviewLine & { lineNo: number; taxPaise: number };

/** One active payment mode of the hospital (no internal ids). */
export type PaymentMode = { code: string; name: string; requiresReference: boolean };

export type PaymentModesResponse = {
  items: PaymentMode[];
  defaultCode: string | null;
  /** Most payment rows one receipt may carry (from the API, never hardcoded here). */
  maxLines: number;
};

/** One line of a split payment as the API takes it. */
export type PaymentLinePayload = {
  paymentModeCode: string;
  amountPaise: number;
  referenceNo?: string;
};

/** One receipt (a split payment is ONE receipt with several payments). */
export type ReceiptView = { receiptNumber: string; totalPaise: number; issuedAt: string };

export type PaymentView = {
  id: string;
  receiptNumber: string;
  amountPaise: number;
  paymentMode: { code: string; name: string };
  referenceNo: string | null;
  paidAt: string;
};

export type BillView = {
  id: string;
  billNumber: string;
  billType: string;
  billDate: string;
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  paymentStatus: 'UNPAID' | 'PART_PAID' | 'PAID';
  /** Who saved the bill and their role ("Billed by"). */
  billedBy?: string;
  lines?: BillLineView[];
  receipts?: ReceiptView[];
  payments?: PaymentView[];
};

export type VisitView = {
  id: string;
  status: 'AWAITING_PAYMENT' | 'WAITING' | 'IN_CONSULTATION' | 'COMPLETED' | 'CANCELLED';
  visitType: VisitKind;
  visitDate: string;
  branch: { id: string; name: string };
  patient: {
    id: string;
    uhid: string;
    name: string;
    gender: string | null;
    dobIsEstimated: boolean;
    ageYears: number | null;
    age: { years: number; months: number; days: number } | null;
  };
  /** Set only on the visit of an inpatient order. */
  inpatientIpNumber?: string;
  /** Null only for a reception scan order of a walk-in (visitType SCAN_ORDER). */
  doctor: { id: string; code: string; name: string } | null;
  previousVisitId: string | null;
  token: { date: string; no: number; label: string } | null;
  queuedAt: string | null;
  createdAt: string;
  /** What the patient told reception (editable until the doctor starts) and who billed the visit. */
  receptionSymptoms?: string | null;
  createdByName?: string;
  /** The hospital's setting: show the patient card button after payment (single visit read only). */
  patientCardAutoPrint?: boolean;
  /** Absent for callers without opd.billing.read. */
  bill?: BillView | null;
  replayed?: boolean;
};

export type VisitListResponse = {
  items: VisitView[];
  total: number;
  page: number;
  pageSize: number;
};

/** What the patient record's Visits and Bills tabs receive from the page. */
export type VisitsTabData =
  | { status: 'ok'; data: VisitListResponse }
  | { status: 'noAccess' }
  | { status: 'error'; message: string };

/** One row on the patient Bills tab (consultation or tests). */
export type PatientBillListItem = {
  id: string;
  visitId: string;
  billNumber: string;
  billType: 'CONSULTATION' | 'INVESTIGATION';
  billDate: string;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  paymentStatus: BillView['paymentStatus'];
  visitStatus: VisitView['status'];
};

export type PatientBillListResponse = {
  items: PatientBillListItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type BillsTabData =
  | { status: 'ok'; data: PatientBillListResponse }
  | { status: 'noAccess' }
  | { status: 'error'; message: string };

/** pricingNote the API puts on a consultation line made free by the repeat-visit window. */
export const REPEAT_VISIT_NOTE = 'REPEAT_VISIT_FREE_WINDOW';

/** One visit of the patient page summary (the API trims it to what the caller may see). */
export type OverviewVisit = {
  id: string;
  visitDate: string;
  createdAt: string;
  status: VisitView['status'];
  visitType: VisitKind;
  token: { label: string } | null;
  doctor: { name: string; department: string | null };
  /** The words reception typed: the only clinical-looking line reception ever gets. */
  receptionSymptoms: string | null;
  /** Only with opd.billing.read. */
  feePaise?: number | null;
  /** Only with opd.notes.read (the doctor's side). */
  diagnosis?: string | null;
};

export type OverviewBill = {
  id: string;
  visitId: string;
  billNumber: string;
  billType: string;
  billDate: string;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  receiptNumbers: string[];
  modes: string[];
};

/**
 * `GET /patients/:id/overview`: the last 3 visits, the last 3 bills, the free follow-up window and up to 3 other
 * patients with the same phone. A part the caller may not see is null (the page hides that card).
 */
export type PatientOverviewData = {
  registeredBranchName: string;
  visits: { total: number; items: OverviewVisit[] } | null;
  bills: { total: number; netPaidPaise: number; items: OverviewBill[] } | null;
  /** Inpatient deposits, which have no bill; only for who may see IPD charges, when there are any. */
  ipdDeposits?: { depositPaise: number; refundedPaise: number };
  followUp: { until: string; days: number; doctorName: string } | null;
  samePhone: Array<{
    id: string;
    uhid: string;
    name: string;
    gender: string | null;
    ageYears: number | null;
  }>;
};

/** What the record page hands the Overview tab. */
export type PatientOverviewState =
  | { status: 'ok'; data: PatientOverviewData }
  | { status: 'none' }
  | { status: 'error'; message: string };
