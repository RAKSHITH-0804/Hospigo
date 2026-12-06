import { PHARMACY_PERMISSION } from '../pharmacy-stock/pharmacy-stock.config';
/** Pharmacy P1c(a): stock transfers between branches. No screen text here (the web has its own copy file). */
export const PHARMACY_TRANSFERS_CONFIG = {
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
  keyHeader: 'idempotency-key',
  noteMax: 300,
  maxLines: 50,
  /** batch lines a confirmation may carry (one medicine can be spread over several batches) */
  maxReceiveLines: 500,
  listPageSize: 25,
  referenceType: 'TRANSFER',
  boxes: ['out', 'in', 'all'] as const,
  entryUnits: ['BOX', 'PACK', 'UNIT'] as const,
} as const;

export type TransferBox = (typeof PHARMACY_TRANSFERS_CONFIG.boxes)[number];
export type TransferStatus = 'IN_TRANSIT' | 'RECEIVED' | 'RECEIVED_WITH_DIFFERENCE';

/** Sending and confirming a transfer are stock corrections of the branch: pharmacy.stock.adjust (Rakshith's decision). */
export const PHARMACY_TRANSFER_PERMISSION = PHARMACY_PERMISSION.stockAdjust;

export const PHARMACY_TRANSFER_AUDIT = {
  send: { action: 'PHARMACY_TRANSFER_SEND', entityType: 'pharmacy_transfers' },
  receive: { action: 'PHARMACY_TRANSFER_RECEIVE', entityType: 'pharmacy_transfers' },
} as const;

export const TRANSFER_NOTICE_KIND = 'TRANSFER_DIFFERENCE';
