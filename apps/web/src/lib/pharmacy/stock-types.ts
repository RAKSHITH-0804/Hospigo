/** Pharmacy stock (P1-4b): the shapes of the API answers and the route paths. */

const API_PHARMACY_STOCK = '/pharmacy/stock';
export const API_PHARMACY_STOCK_OVERVIEW = `${API_PHARMACY_STOCK}/overview`;

export const PHARMACY_STOCK_ROUTES = {
  overview: '/api/staff/pharmacy/stock/overview',
  batches: '/api/staff/pharmacy/stock/batches',
  receipts: '/api/staff/pharmacy/stock/receipts',
  preview: '/api/staff/pharmacy/stock/receipts/preview',
  settings: '/api/staff/pharmacy/stock/settings',
} as const;

/** How a quantity reads on the shelf (sent by the API; the web never repeats the arithmetic). */
export type StockBreakdown = {
  boxes: number;
  packs: number;
  units: number;
  /** Below 0: a sale went out before its goods were entered; the parts then read as the amount short. */
  negative?: true;
};

export type OverviewRow = {
  medicineId: string;
  code: string;
  name: string;
  unit: string | null;
  unitsPerPack: number;
  packsPerBox: number | null;
  packUnit: string | null;
  active: boolean;
  reorderLevel: number;
  sellableUnits: number;
  sellable: StockBreakdown;
  expiredUnits: number;
  expiringUnits: number;
  earliestExpiry: string | null;
  /** Sum of the batches below 0 (0 or less) and whether there is one. */
  negativeUnits?: number;
  hasNegative?: boolean;
  belowReorder: boolean;
  outOfStock: boolean;
};

export type OverviewResponse = {
  today: string;
  expiringSoonDays: number;
  page: number;
  pageSize: number;
  total: number;
  items: OverviewRow[];
};

export type BatchStatus = 'OK' | 'EXPIRING_SOON' | 'EXPIRED' | 'EMPTY' | 'NEGATIVE';

export type BatchRow = {
  id: string;
  medicineId: string;
  medicineCode: string;
  medicineName: string;
  unit: string | null;
  packUnit: string | null;
  unitsPerPack: number;
  packsPerBox: number | null;
  batchNumber: string;
  expiryDate: string;
  daysToExpiry: number;
  quantityUnits: number;
  breakdown: StockBreakdown;
  mrpPerPackPaise: number;
  /** Left out by the API for people who may not receive or adjust stock. */
  costPerPackPaise?: number;
  status: BatchStatus;
  expired: boolean;
  nearExpiry: boolean;
};

export type BatchesResponse = {
  today: string;
  expiringSoonDays: number;
  canSeeCost: boolean;
  page: number;
  pageSize: number;
  total: number;
  items: BatchRow[];
};

export type MovementRow = {
  id: string;
  type: string;
  quantityDelta: number;
  quantityAfter: number;
  reason: string | null;
  referenceType: string | null;
  referenceId: string | null;
  receiptId: string | null;
  costPerPackPaise?: number;
  createdAt: string;
  createdBy: string | null;
};

export type BatchDetail = BatchRow & { canSeeCost: boolean; movements: MovementRow[] };

export type EntryUnit = 'BOX' | 'PACK' | 'UNIT';

export type ReceiptSummary = {
  id: string;
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  supplierInvoiceNo: string;
  receivedDate: string;
  totalPaise: number;
  lineCount: number;
  createdAt: string;
};

export type ReceiptsResponse = {
  page: number;
  pageSize: number;
  total: number;
  items: ReceiptSummary[];
};

export type ReceiptLineView = {
  lineNo: number;
  medicineId: string;
  medicineCode: string;
  medicineName: string;
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  enteredUnit: EntryUnit;
  enteredQuantity: number;
  freeQuantity: number;
  unitsPerPack: number;
  packsPerBox: number | null;
  paidUnits: number;
  freeUnits: number;
  quantityUnits: number;
  enteredPricePaise: number;
  lineTotalPaise: number;
  costPerPackPaise: number;
  mrpPerPackPaise: number;
};

export type ReceiptDetail = ReceiptSummary & { note: string | null; lines: ReceiptLineView[] };

/** One line as the receive form sends it to the preview and to the receipt. */
export type ReceiptLineInput = {
  medicineId: string;
  batchNumber: string;
  expiry: string;
  enteredUnit: EntryUnit;
  enteredQuantity: number;
  freeQuantity: number;
  enteredPricePaise: number;
  mrpPerPackPaise: number;
};

export type PreviewLine = {
  lineNo: number;
  medicineId: string;
  quantityUnits: number;
  paidUnits: number;
  freeUnits: number;
  breakdown: StockBreakdown;
  expiryDate: string;
  lineTotalPaise: number;
  costPerPackPaise: number;
  mrpPerPackPaise: number;
  /** Sales that went out before this delivery was entered (units below 0), what this receipt offsets, and what the new batch shows after saving. */
  negativeUnits?: number;
  negativeCleared?: number;
  unitsAfterOffset?: number;
  warnings: {
    mrpBelowCost: boolean;
    medicineInactive: boolean;
    expired: boolean;
    batchExists: boolean;
    expiryDiffersFromBatch: boolean;
    mrpDiffersFromBatch: boolean;
  };
};

export type PreviewResponse = { today: string; totalPaise: number; lines: PreviewLine[] };

export type ReceiptBodyInput = {
  supplierId: string;
  supplierInvoiceNo: string;
  receivedDate: string;
  note?: string;
  idempotencyKey: string;
  lines: ReceiptLineInput[];
};

export type ReceiptResult = ReceiptDetail & { replay: boolean };

export type StockSettings = {
  expiringSoonDays: number;
  defaultDays: number;
  minDays: number;
  maxDays: number;
};

export type OverviewFilter = 'all' | 'low' | 'expiring' | 'expired' | 'out' | 'negative';
export type BatchFilter = 'available' | 'expiring' | 'expired' | 'empty' | 'all';
export type StockView = 'shelf' | 'batches' | 'receipts';
