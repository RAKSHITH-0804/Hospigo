/**
 * What the stock engine can refuse. The engine knows nothing about HTTP: the API (P1-4a) maps a code to a status
 * and a plain reason. `field` names the input at fault when there is one; `details` holds small facts (numbers).
 */
export type StockErrorCode =
  | 'INSUFFICIENT_STOCK'
  | 'BATCH_MOVED'
  | 'EXPIRY_MISMATCH'
  | 'MRP_MISMATCH'
  | 'PACK_STRUCTURE_CHANGED'
  | 'MEDICINE_NOT_FOUND'
  | 'MEDICINE_INACTIVE'
  | 'MEDICINE_OFF_FOR_BRANCH'
  | 'EXPIRED_STOCK_CANNOT_BE_RECEIVED'
  | 'BATCH_NOT_FOUND'
  | 'BATCH_EXPIRED'
  | 'BATCH_TOO_NEAR_EXPIRY'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'IDEMPOTENCY_RACE'
  | 'DUPLICATE_INVOICE'
  | 'DUPLICATE_BATCH_IN_RECEIPT'
  | 'ENTRY_UNIT_NOT_AVAILABLE'
  | 'QUANTITY_INVALID'
  | 'MONEY_INVALID'
  | 'LINE_TOO_LARGE'
  | 'RECEIPT_TOO_LARGE'
  | 'SUPPLIER_NOT_FOUND'
  | 'SUPPLIER_INACTIVE'
  | 'REASON_REQUIRED'
  | 'BATCH_NUMBER_INVALID'
  | 'EXPIRY_INVALID'
  | 'DATE_INVALID'
  | 'INVOICE_INVALID'
  | 'KEY_INVALID'
  | 'NO_LINES'
  | 'TOO_MANY_LINES'
  | 'REFERENCE_INVALID'
  | 'RECEIPT_REQUIRED';

export class StockEngineError extends Error {
  constructor(
    readonly code: StockErrorCode,
    readonly field?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(field ? `${code} (${field})` : code);
    this.name = 'StockEngineError';
  }
}
