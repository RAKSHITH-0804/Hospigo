/**
 * A rule of the database that refused a write, as the API's own refusal.
 *
 * The account rules (migrations 20261231110000 and 20261231120000) raise SQLSTATE `HG001` with
 * `HOSPIGO_RULE:<code word>`. The word is one the API already answers with, so a route that forgot
 * its own check still gives the person the same 409, the same words and the same activity line.
 * The check in the route stays the real one (account-guard.ts): it can say "not found" first.
 */
import type { HttpException } from '@nestjs/common';
import { opdError, OpdErrorCode } from '../modules/opd-visits/opd-visit.errors';

const RULE_STATE = 'HG001';
const RULE_WORD = /^HOSPIGO_RULE:([A-Z_]+)$/;

type DatabaseCause = { originalCode?: unknown; originalMessage?: unknown };

/** The refusal to answer with, or null when the error is not one of the database's own rules. */
export function databaseRefusal(error: unknown): HttpException | null {
  // the driver keeps what Postgres said in `cause`; a raw query wraps it once more
  const err = error as {
    cause?: DatabaseCause;
    meta?: { driverAdapterError?: { cause?: DatabaseCause } };
  } | null;
  const cause = err?.meta?.driverAdapterError?.cause ?? err?.cause;
  if (cause?.originalCode !== RULE_STATE || typeof cause.originalMessage !== 'string') {
    return null;
  }
  const word = RULE_WORD.exec(cause.originalMessage)?.[1];
  return word ? opdError(409, OpdErrorCode.STAFF_CONFLICT, { reason: word }) : null;
}
