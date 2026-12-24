import { HttpException } from '@nestjs/common';

/** Codes a refusal may carry into its log line: capitals and underscores, so never a sentence or a value. */
const CODE = /^[A-Z][A-Z0-9_]{0,59}$/;
/** The name of a field of a request: one word, never its content. */
const FIELD = /^[A-Za-z][A-Za-z0-9_.]{0,39}$/;

export type RefusalCodes = { errorCode?: string; reason?: string; field?: string };

const only = (value: unknown, pattern: RegExp): value is string =>
  typeof value === 'string' && pattern.test(value);

/** `{ errorCode, reason, field }` out of an object, each kept only when it has the shape of a code. */
export function pickCodes(source: unknown, codeKey: 'code' | 'errorCode' = 'code'): RefusalCodes {
  if (typeof source !== 'object' || source === null) return {};
  const body = source as Record<string, unknown>;
  const errorCode = body[codeKey];
  return {
    ...(only(errorCode, CODE) ? { errorCode } : {}),
    ...(only(body.reason, CODE) ? { reason: body.reason } : {}),
    // Only for a box left empty, whose name is one of ours. An unknown or extra key is whatever the
    // sender typed, so it is never kept.
    ...(body.reason === 'REQUIRED' && only(body.field, FIELD) ? { field: body.field } : {}),
  };
}

/** Why a request was refused, in codes only: kept with its activity line so the log can say it in words. */
export function refusalCodes(error: unknown): RefusalCodes {
  return error instanceof HttpException ? pickCodes(error.getResponse()) : {};
}
