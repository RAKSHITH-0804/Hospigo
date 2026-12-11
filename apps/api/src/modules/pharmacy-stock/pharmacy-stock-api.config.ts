import { PHARMACY_PERMISSION } from './pharmacy-stock.config';
/** Pharmacy P1-4a: the stock routes. No UI text here (the web has its own copy file). */
export const PHARMACY_STOCK_API_CONFIG = {
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
  /** The header that carries the idempotency key of a write (the body field `idempotencyKey` is also read). */
  keyHeader: 'idempotency-key',
  reasonMax: 300,
  noteMax: 300,
  invoiceMax: 60,
  listDefaultPageSize: 25,
  listMaxPageSize: 100,
  searchMaxLength: 60,
  /** Newest movements shown in the batch drawer. */
  historyLimit: 100,
  expiringSoonDefaultDays: 90,
  expiringSoonMinDays: 1,
  expiringSoonMaxDays: 730,
  /** The most medicines asked about in one availability call (a prescription holds a handful). */
  availabilityMaxIds: 20,
  prescriptionValidDefaultDays: 3,
  prescriptionValidMinDays: 1,
  prescriptionValidMaxDays: 30,
  overviewFilters: ['all', 'low', 'expiring', 'expired', 'out', 'negative'] as const,
  batchFilters: ['available', 'all', 'expiring', 'expired', 'empty'] as const,
  entryUnits: ['BOX', 'PACK', 'UNIT'] as const,
} as const;

export type OverviewFilter = (typeof PHARMACY_STOCK_API_CONFIG.overviewFilters)[number];
export type BatchFilter = (typeof PHARMACY_STOCK_API_CONFIG.batchFilters)[number];

/** Permissions the stock routes use (one place, so the cost rule and the routes cannot drift apart). */
export const PHARMACY_STOCK_PERMISSIONS = {
  read: PHARMACY_PERMISSION.stockRead,
  receive: PHARMACY_PERMISSION.stockReceive,
  adjust: PHARMACY_PERMISSION.stockAdjust,
  settings: PHARMACY_PERMISSION.settingsWrite,
  /** The doctor's stock check: the quantity available while prescribing (own branch, quantity only). */
  check: PHARMACY_PERMISSION.stockCheck,
} as const;

/** Who may see cost prices: only people who may receive stock (the buying side; changed from "receive or adjust" when the Pharmacist got adjust instead of receive). Enforced in the API answer. */
export const PHARMACY_COST_PERMISSIONS = [PHARMACY_STOCK_PERMISSIONS.receive] as const;

export const PHARMACY_STOCK_AUDIT = {
  receipt: { action: 'PHARMACY_GOODS_RECEIPT', entityType: 'pharmacy_goods_receipts' },
  adjust: { action: 'PHARMACY_STOCK_ADJUST', entityType: 'pharmacy_stock_batches' },
  settings: { action: 'PHARMACY_SETTINGS_CHANGE', entityType: 'pharmacy_settings' },
} as const;
