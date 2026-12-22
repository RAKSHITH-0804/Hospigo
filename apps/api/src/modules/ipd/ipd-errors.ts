import { HttpException } from '@nestjs/common';

/** Stable machine codes. The web maps them to words; the API carries no UI text. */
export const IpdErrorCode = {
  INVALID: 'IPD_INVALID',
  CONFLICT: 'IPD_CONFLICT',
  NOT_FOUND: 'IPD_NOT_FOUND',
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
export const notFound = (): never => {
  throw ipdError(404, IpdErrorCode.NOT_FOUND);
};

/** A unique index refused the row (Prisma P2002, or the raw PostgreSQL code). */
export function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === 'P2002' || code === '23505';
}
