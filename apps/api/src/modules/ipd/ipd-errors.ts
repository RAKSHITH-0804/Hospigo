import { HttpException } from '@nestjs/common';

/** Stable machine codes. The web maps them to words; the API carries no UI text. */
export const IpdErrorCode = {
  INVALID: 'IPD_INVALID',
  CONFLICT: 'IPD_CONFLICT',
  NOT_FOUND: 'IPD_NOT_FOUND',
  FORBIDDEN: 'IPD_FORBIDDEN',
} as const;

export function ipdError(
  status: number,
  code: (typeof IpdErrorCode)[keyof typeof IpdErrorCode] | string,
  extra?: Record<string, unknown>,
): HttpException {
  return new HttpException({ statusCode: status, code, ...extra }, status);
}

export const invalid = (field: string, reason: string): never => {
  throw ipdError(400, IpdErrorCode.INVALID, { field, reason });
};
export const conflict = (reason: string): never => {
  throw ipdError(409, IpdErrorCode.CONFLICT, { reason });
};
export const forbidden = (reason: string): never => {
  throw ipdError(403, IpdErrorCode.FORBIDDEN, { reason });
};
export const notFound = (): never => {
  throw ipdError(404, IpdErrorCode.NOT_FOUND);
};

/** A unique index refused the row (Prisma P2002, or the raw PostgreSQL code). */
export function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === 'P2002' || code === '23505';
}

/** A database rule (check violation, SQLSTATE 23514) refused the change. */
export function isRuleViolation(error: unknown): boolean {
  const e = error as {
    code?: unknown;
    cause?: { code?: unknown; originalCode?: unknown };
    meta?: { code?: unknown; driverAdapterError?: { cause?: { originalCode?: unknown } } };
  } | null;
  return [
    e?.code,
    e?.cause?.code,
    e?.cause?.originalCode,
    e?.meta?.code,
    e?.meta?.driverAdapterError?.cause?.originalCode,
  ].includes('23514');
}
