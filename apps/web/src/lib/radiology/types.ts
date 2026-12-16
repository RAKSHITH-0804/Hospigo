/** Radiology (R0 to R2): the shapes of the API answers and the paths of the route handlers. No UI text here. */

/** Paths on the API (called from the server pages). */
export const API_RADIOLOGY_HOME = '/radiology/home';
export const API_RADIOLOGY_PENDING = '/radiology/orders/pending';
export const API_RADIOLOGY_SCANS = '/radiology/scans';
export const API_RADIOLOGY_CONSUMABLES = '/radiology/consumables';

/** Paths of our own route handlers (called from the browser). */
export const RADIOLOGY_ROUTES = {
  pending: '/api/staff/radiology/orders/pending',
  scans: '/api/staff/radiology/scans',
  consumables: '/api/staff/radiology/consumables',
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
