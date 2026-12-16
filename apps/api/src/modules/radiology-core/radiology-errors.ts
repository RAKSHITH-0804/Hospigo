import { HttpException } from '@nestjs/common';

/** Stable machine codes. The web maps them to words; the API carries no UI text. */
export const RadiologyErrorCode = {
  INVALID: 'RADIOLOGY_INVALID',
  CONFLICT: 'RADIOLOGY_CONFLICT',
  NOT_FOUND: 'RADIOLOGY_NOT_FOUND',
  FORBIDDEN: 'RADIOLOGY_FORBIDDEN',
} as const;

export function radiologyError(
  status: number,
  code: (typeof RadiologyErrorCode)[keyof typeof RadiologyErrorCode],
  extra?: Record<string, unknown>,
): HttpException {
  return new HttpException({ statusCode: status, code, ...extra }, status);
}

export const invalid = (field: string, reason: string): never => {
  throw radiologyError(400, RadiologyErrorCode.INVALID, { field, reason });
};
export const conflict = (reason: string): never => {
  throw radiologyError(409, RadiologyErrorCode.CONFLICT, { reason });
};
export const notFound = (): never => {
  throw radiologyError(404, RadiologyErrorCode.NOT_FOUND);
};
export const forbidden = (reason: string): never => {
  throw radiologyError(403, RadiologyErrorCode.FORBIDDEN, { reason });
};

/** A refusal raised by a parser; the service turns it into the 400 answer. */
export class RadiologyRuleError extends Error {
  constructor(
    readonly field: string,
    readonly reason: string,
  ) {
    super(`${field}: ${reason}`);
  }
}

/** Run a parser and turn its refusal into the API error (field and reason, plain codes). */
export function parsed<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof RadiologyRuleError) {
      throw radiologyError(400, RadiologyErrorCode.INVALID, {
        field: error.field,
        reason: error.reason,
      });
    }
    throw error;
  }
}
