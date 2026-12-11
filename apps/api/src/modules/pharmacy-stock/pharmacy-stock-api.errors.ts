import { HttpException } from '@nestjs/common';
import { PharmacyErrorCode, pharmacyError } from './pharmacy-errors';
import { StockEngineError, type StockErrorCode } from './engine/stock-errors';

/** What can be put right by changing the request or the situation: 409 with the reason code. */
const CONFLICTS = new Set<StockErrorCode>([
  'INSUFFICIENT_STOCK',
  'EXPIRY_MISMATCH',
  'BATCH_EXPIRED',
  'BATCH_TOO_NEAR_EXPIRY',
  'MRP_MISMATCH',
  'PACK_STRUCTURE_CHANGED',
  'MEDICINE_INACTIVE',
  'MEDICINE_OFF_FOR_BRANCH',
  'EXPIRED_STOCK_CANNOT_BE_RECEIVED',
  'IDEMPOTENCY_KEY_REUSED',
  'IDEMPOTENCY_RACE',
  'DUPLICATE_INVOICE',
  'DUPLICATE_BATCH_IN_RECEIPT',
  'SUPPLIER_INACTIVE',
]);

/** The engine knows no HTTP; this is the one place a stock refusal becomes an API error. */
export function stockHttpError(error: StockEngineError): HttpException {
  if (error.code === 'BATCH_NOT_FOUND') {
    return pharmacyError(404, PharmacyErrorCode.NOT_FOUND);
  }
  if (CONFLICTS.has(error.code)) {
    return pharmacyError(409, PharmacyErrorCode.CONFLICT, {
      reason: error.code,
      ...(error.field ? { field: error.field } : {}),
      ...(error.details ? { details: error.details } : {}),
    });
  }
  return pharmacyError(400, PharmacyErrorCode.INVALID, {
    field: error.field ?? 'body',
    reason: error.code,
    ...(error.details ? { details: error.details } : {}),
  });
}

/** Runs a stock engine call and turns its refusals into API errors. */
export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof StockEngineError) throw stockHttpError(error);
    throw error;
  }
}
