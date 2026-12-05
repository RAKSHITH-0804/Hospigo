import type { StockBreakdown } from './stock-types';

/** Stock transfers between branches (P1c(a)) and the Pharmacy notices: what the API sends and the routes the browser calls. */

export const PHARMACY_TRANSFER_ROUTES = {
  list: '/api/staff/pharmacy/transfers',
  branches: '/api/staff/pharmacy/transfers/branches',
  notices: '/api/staff/pharmacy/notices',
} as const;

export type TransferStatus = 'IN_TRANSIT' | 'RECEIVED' | 'RECEIVED_WITH_DIFFERENCE';
export type TransferBox = 'out' | 'in' | 'all';
export type TransferEntryUnit = 'BOX' | 'PACK' | 'UNIT';

export type TransferSummary = {
  id: string;
  status: TransferStatus;
  fromBranch: { id: string; name: string | null };
  toBranch: { id: string; name: string | null };
  note: string | null;
  sentAt: string;
  receivedAt: string | null;
  lineCount: number;
  unitsSent: number;
  unitsReceived: number | null;
  difference: boolean;
};

export type TransferLine = {
  id: string;
  lineNo: number;
  medicineId: string;
  medicineCode: string | null;
  medicineName: string | null;
  unit: string | null;
  packUnit: string | null;
  packsPerBox: number | null;
  unitsPerPack: number;
  batchNumber: string;
  expiryDate: string;
  quantitySent: number;
  sent: StockBreakdown;
  quantityReceived: number | null;
  received: StockBreakdown | null;
  shortBy: number | null;
};

export type TransferDetail = TransferSummary & { lines: TransferLine[]; replay?: boolean };
export type TransferList = {
  page: number;
  pageSize: number;
  total: number;
  items: TransferSummary[];
};

export type TransferLineInput = {
  medicineId: string;
  enteredUnit: TransferEntryUnit;
  enteredQuantity: number;
};

export type PharmacyNotice = {
  id: string;
  kind: string;
  referenceType: string | null;
  referenceId: string | null;
  details: Record<string, number | string | boolean>;
  createdAt: string;
  read: boolean;
};
export type NoticeList = {
  page: number;
  pageSize: number;
  total: number;
  unread: number;
  items: PharmacyNotice[];
};
