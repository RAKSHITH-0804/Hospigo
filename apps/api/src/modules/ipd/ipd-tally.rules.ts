/** The billing tally: what may be written, signed and charged. Pure parsers; money is integer paise. */
import { invalid } from './ipd-errors';
import { keyOf, MONEY_LIMITS } from './ipd-money.rules';
import { date, fields, idField, oneOf, whole } from './ipd-setup.rules';
import { IPD_LIMITS } from './ipd.config';

export const TALLY_LIMITS = { signAtOnce: 200 } as const;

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
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > TALLY_LIMITS.signAtOnce) {
    return invalid('entryIds', 'REQUIRED');
  }
  if (!ids.every((id) => typeof id === 'string' && IPD_LIMITS.idPattern.test(id))) {
    return invalid('entryIds', 'CHOICE_INVALID');
  }
  return { entryIds: [...new Set(ids as string[])] };
}

export function parseVisitFee(body: unknown) {
  const b = fields(body, ['feePaise', 'effectiveFrom']);
  return {
    feePaise: whole(b, 'feePaise', 0, IPD_LIMITS.amountMax),
    effectiveFrom: date(b, 'effectiveFrom'),
  };
}
