import { PHARMACY_PERMISSION } from '../pharmacy-stock/pharmacy-stock.config';
/** Pharmacy P1b: purchase orders. No screen text here (the web has its own copy file). */
export const PHARMACY_PO_CONFIG = {
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
  keyHeader: 'idempotency-key',
  keyMin: 8,
  keyMax: 80,
  noteMax: 300,
  maxLines: 200,
  listPageSize: 25,
  historyPageSize: 25,
  searchMaxLength: 60,
  entryUnits: ['BOX', 'PACK', 'UNIT'] as const,
  statuses: [
    'DRAFT',
    'PENDING_APPROVAL',
    'SENT',
    'PART_RECEIVED',
    'RECEIVED',
    'CANCELLED',
  ] as const,
} as const;

export type PoStatus = (typeof PHARMACY_PO_CONFIG.statuses)[number];

export const PHARMACY_PO_PERMISSIONS = {
  /** create, edit, send, cancel, receive against an order, read (the buying side) */
  manage: PHARMACY_PERMISSION.stockReceive,
  /** approve or send back an order when the hospital setting asks for approval */
  approve: PHARMACY_PERMISSION.settingsWrite,
} as const;

export const PHARMACY_PO_AUDIT = {
  create: { action: 'PHARMACY_PO_CREATE', entityType: 'pharmacy_purchase_orders' },
  change: { action: 'PHARMACY_PO_CHANGE', entityType: 'pharmacy_purchase_orders' },
  status: { action: 'PHARMACY_PO_STATUS', entityType: 'pharmacy_purchase_orders' },
  receive: { action: 'PHARMACY_PO_RECEIVE', entityType: 'pharmacy_purchase_orders' },
} as const;
