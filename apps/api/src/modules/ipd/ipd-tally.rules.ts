/** The billing tally: what may be written, signed and charged. Pure parsers; money is integer paise. */
import { invalid } from './ipd-errors';
import { keyOf, MONEY_LIMITS } from './ipd-money.rules';
import { date, fields, idField, oneOf, whole } from './ipd-setup.rules';
import { IPD_LIMITS } from './ipd.config';

/** As many entries as the doctor's list shows. */
export const TALLY_LIMITS = { signAtOnce: 500 } as const;

export function parseTallyEntry(body: unknown) {
  const b = fields(body, [
    'date',
    'kind',
    'doctorId',
    'quantity',
    'chargeItemId',
    'idempotencyKey',
  ]);
  const kind = oneOf(b, 'kind', ['VISIT', 'PROCEDURE'] as const);
  if (kind === 'VISIT' && b.chargeItemId !== undefined) {
    return invalid('chargeItemId', 'CHOICE_INVALID');
  }
  return {
    date: date(b, 'date'),
    kind,
    doctorId: idField(b, 'doctorId'),
    quantity: whole(b, 'quantity', 1, MONEY_LIMITS.quantityMax),
    chargeItemId: kind === 'PROCEDURE' ? idField(b, 'chargeItemId') : null,
    idempotencyKey: keyOf(b),
  };
}

/** The entries a doctor signs: exactly the ones shown to them. */
export function parseSigning(body: unknown) {
  const b = fields(body, ['entryIds']);
  const ids = b.entryIds;
  if (!Array.isArray(ids) || ids.length === 0) return invalid('entryIds', 'REQUIRED');
  if (ids.length > TALLY_LIMITS.signAtOnce) return invalid('entryIds', 'TOO_MANY');
  if (!ids.every((id) => typeof id === 'string' && IPD_LIMITS.idPattern.test(id))) {
    return invalid('entryIds', 'CHOICE_INVALID');
  }
  return { entryIds: [...new Set(ids as string[])] };
}

export function parseVisitFee(body: unknown) {
  const b = fields(body, ['feePaise', 'effectiveFrom']);
  return {
    // a doctor whose visits are not billed has no fee at all: a fee of zero could never be charged
    feePaise: whole(b, 'feePaise', 1, IPD_LIMITS.amountMax),
    effectiveFrom: date(b, 'effectiveFrom'),
  };
}
