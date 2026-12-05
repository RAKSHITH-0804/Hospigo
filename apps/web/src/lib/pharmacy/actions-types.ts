import type { StockBreakdown } from './stock-types';

/** Stock changes (write-off, disposal, supplier returns, stock audit): what the API sends and the routes the browser calls. */

const BASE = '/api/staff/pharmacy/stock';
export const PHARMACY_ACTION_ROUTES = {
  writeOffs: `${BASE}/write-offs`,
  disposals: `${BASE}/disposals`,
  returns: `${BASE}/supplier-returns`,
  audits: `${BASE}/audits`,
} as const;

/** The kinds of notice these actions write (a notice of another kind is not shown on the Stock changes tab). */
export const ACTION_NOTICE_KINDS = [
  'STOCK_WRITE_OFF',
  'STOCK_DISPOSAL',
  'STOCK_ADJUSTMENT',
  'SUPPLIER_RETURN',
  'STOCK_AUDIT',
] as const;

export type ActionResult = {
  replay: boolean;
  movementId: string;
  batchNumber: string;
  medicineName: string;
  quantityAfter: number;
};

export type ReturnLineInput = { batchId: string; quantityUnits: number; reason: string };

export type ReturnLine = {
  id: string;
  lineNo: number;
  medicineCode: string | null;
  medicineName: string | null;
  unit: string | null;
  packUnit: string | null;
  packsPerBox: number | null;
  unitsPerPack: number;
  batchNumber: string | null;
  expiryDate: string | null;
  quantityUnits: number;
  returned: StockBreakdown | null;
  reason: string;
};

export type ReturnSummary = {
  id: string;
  supplier: { id: string; code: string | null; name: string | null };
  creditNoteNo: string | null;
  createdAt: string;
  lineCount: number;
  unitsReturned: number;
};

export type ReturnDetail = Omit<ReturnSummary, 'lineCount'> & {
  note: string | null;
  lines: ReturnLine[];
  replay?: boolean;
};

export type AuditStatus = 'OPEN' | 'APPROVED' | 'CANCELLED';

export type AuditSummary = {
  id: string;
  status: AuditStatus;
  note: string | null;
  createdAt: string;
  approvedAt: string | null;
  cancelledAt: string | null;
  lineCount: number;
  countedCount: number;
  differenceLines: number;
  linesChanged: number | null;
  unitsPlus: number | null;
  unitsMinus: number | null;
};

export type AuditLine = {
  id: string;
  lineNo: number;
  medicineCode: string | null;
  medicineName: string | null;
  unit: string | null;
  packUnit: string | null;
  packsPerBox: number | null;
  unitsPerPack: number;
  batchNumber: string | null;
  expiryDate: string | null;
  systemUnits: number;
  countedUnits: number | null;
  difference: number | null;
  movedSince: boolean;
};

export type AuditDetail = AuditSummary & { lines: AuditLine[] };

export type Paged<T> = { page: number; pageSize: number; total: number; items: T[] };
