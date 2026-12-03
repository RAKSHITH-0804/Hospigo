import { HttpException } from '@nestjs/common';
import { MedicineRuleError } from './pharmacy-medicines.rules';

/** Stable machine codes. The web maps them to words; the API carries no UI text. */
export const PharmacyErrorCode = {
  INVALID: 'PHARMACY_INVALID',
  CONFLICT: 'PHARMACY_CONFLICT',
  NOT_FOUND: 'PHARMACY_NOT_FOUND',
  FORBIDDEN: 'PHARMACY_FORBIDDEN',
} as const;

export function pharmacyError(
  status: number,
  code: (typeof PharmacyErrorCode)[keyof typeof PharmacyErrorCode],
  extra?: Record<string, unknown>,
): HttpException {
  return new HttpException({ statusCode: status, code, ...extra }, status);
}

export const invalid = (field: string, reason: string): never => {
  throw pharmacyError(400, PharmacyErrorCode.INVALID, { field, reason });
};
export const conflict = (reason: string): never => {
  throw pharmacyError(409, PharmacyErrorCode.CONFLICT, { reason });
};
export const notFound = (): never => {
  throw pharmacyError(404, PharmacyErrorCode.NOT_FOUND);
};
export const forbidden = (reason: string): never => {
  throw pharmacyError(403, PharmacyErrorCode.FORBIDDEN, { reason });
};

/** Run a parser and turn its refusal into the API error (field and reason, plain codes). */
export function parsed<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof MedicineRuleError) {
      throw pharmacyError(400, PharmacyErrorCode.INVALID, {
        field: error.field,
        reason: error.reason,
      });
    }
    throw error;
  }
}
