/** The prescription inbox (P2a(a)): what the API sends and the routes the browser calls. */

export const PHARMACY_RX_ROUTES = {
  list: '/api/staff/pharmacy/prescriptions',
  viewLog: '/api/staff/pharmacy/prescriptions/view-log',
  line: '/api/staff/pharmacy/prescriptions/lines',
  settings: '/api/staff/pharmacy/stock/settings',
} as const;

export type RxStatus = 'OPEN' | 'PARTLY_DISPENSED' | 'COMPLETED' | 'EXPIRED';
export type RxLineStatus =
  'PENDING' | 'GIVEN' | 'PARTLY_GIVEN' | 'NOT_TAKEN' | 'BOUGHT_OUTSIDE' | 'EXPIRED';
export type RxFilter = 'open' | 'all';
export type RxMark = 'PENDING' | 'NOT_TAKEN' | 'BOUGHT_OUTSIDE';

export type RxRow = {
  consultationId: string;
  visitId: string;
  status: RxStatus;
  expiresInDays: number;
  completedAt: string;
  lineCount: number;
  pendingCount: number;
  token: string | null;
  tokenIsToday: boolean;
  patient: { id: string; name: string; uhid: string; phoneMasked: string | null };
  doctorName: string;
};

export type RxList = {
  today: string;
  validDays: number;
  page: number;
  pageSize: number;
  total: number;
  items: RxRow[];
};

export type RxLine = {
  id: string;
  lineNo: number;
  /** the catalogue medicine; null for an unlisted one */
  medicineId: string | null;
  medicineName: string;
  isUnlisted: boolean;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string | null;
  /** single units asked for (dose x times a day x days) when the API could read all three; else null */
  prescribedUnits: number | null;
  /** the whole dose over the course in the dose's own words ("15 tablets", "75 ml"); null when it cannot be read */
  totalDose?: string | null;
  state: RxLineStatus;
  status: RxLineStatus;
};

export type RxDetail = {
  consultationId: string;
  visitId: string;
  status: RxStatus;
  expiresInDays: number;
  validDays: number;
  completedAt: string;
  token: string | null;
  doctorName: string;
  advice: string | null;
  patient: { id: string; name: string; uhid: string; gender: string | null; phone: string | null };
  lines: RxLine[];
};

export type RxLineView = { id: string; state: RxLineStatus; status: RxLineStatus };

export type RxLogRow = {
  id: string;
  action: 'OPEN' | 'PRINT';
  createdAt: string;
  consultationId: string;
  viewer: { id: string; name: string | null };
  patient: { id: string; name: string | null; uhid: string | null };
};
export type RxLog = { page: number; pageSize: number; total: number; items: RxLogRow[] };
