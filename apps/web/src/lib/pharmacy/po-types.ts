import type { StockBreakdown } from './stock-types';

/** Purchase orders (P1b): what the API sends and the routes the browser calls. */

export const PHARMACY_PO_ROUTES = {
  list: '/api/staff/pharmacy/purchase-orders',
  medicines: '/api/staff/pharmacy/medicines',
  settings: '/api/staff/pharmacy/stock/settings',
} as const;

export type PoStatus =
  'DRAFT' | 'PENDING_APPROVAL' | 'SENT' | 'PART_RECEIVED' | 'RECEIVED' | 'CANCELLED';
export type PoEntryUnit = 'BOX' | 'PACK' | 'UNIT';
export type PoAction = 'send' | 'approve' | 'reject' | 'cancel' | 'close';

export type PoSupplier = { id: string; code: string | null; name: string | null; active?: boolean };

export type PoSummary = {
  id: string;
  number: string;
  status: PoStatus;
  supplier: PoSupplier;
  createdAt: string;
  sentAt: string | null;
  lineCount: number;
  orderedUnits: number;
  receivedUnits: number;
};

export type PoLine = {
  id: string;
  lineNo: number;
  medicineId: string;
  medicineCode: string | null;
  medicineName: string | null;
  unit: string | null;
  packUnit: string | null;
  packsPerBox: number | null;
  unitsPerPack: number;
  enteredUnit: PoEntryUnit;
  enteredQuantity: number;
  expectedPricePaise: number | null;
  orderedUnits: number;
  receivedUnits: number;
  remainingUnits: number;
  ordered: StockBreakdown;
  received: StockBreakdown;
  remaining: StockBreakdown;
};

export type PoDetail = Omit<PoSummary, 'lineCount'> & {
  branchId: string;
  note: string | null;
  expectedDate: string | null;
  approvedAt: string | null;
  cancelledAt: string | null;
  lines: PoLine[];
  receipts: Array<{ id: string; supplierInvoiceNo: string; receivedDate: string }>;
};

export type PoList = { page: number; pageSize: number; total: number; items: PoSummary[] };

export type PoLineInput = {
  lineId?: string;
  medicineId: string;
  enteredUnit: PoEntryUnit;
  enteredQuantity: number;
  expectedPricePaise?: number;
};
export type PoBodyInput = {
  supplierId: string;
  note?: string;
  expectedDate?: string | null;
  lines: PoLineInput[];
};

export type PoDeliveryLine = {
  poLineId: string;
  batchNumber: string;
  expiry: string;
  enteredUnit: PoEntryUnit;
  enteredQuantity: number;
  freeQuantity: number;
  enteredPricePaise: number;
  mrpPerPackPaise: number;
};
export type PoDeliveryBody = {
  supplierInvoiceNo: string;
  receivedDate: string;
  note?: string;
  idempotencyKey: string;
  lines: PoDeliveryLine[];
};
export type PoDeliveryResult = { replay: boolean; receiptId: string; order: PoDetail };

export type PoSettings = {
  poRequiresApproval: boolean;
  poNumberFormat: string;
  poNumberFormatDefault: string;
};

export type PriceHistoryRow = {
  id: string;
  receivedDate: string;
  supplier: PoSupplier;
  supplierInvoiceNo: string;
  batchNumber: string;
  costPerPackPaise: number;
  mrpPerPackPaise: number;
  quantityUnits: number;
};
export type PriceHistory = {
  medicine: {
    id: string;
    code: string;
    name: string;
    unit: string | null;
    packUnit: string | null;
  };
  page: number;
  pageSize: number;
  total: number;
  items: PriceHistoryRow[];
};
