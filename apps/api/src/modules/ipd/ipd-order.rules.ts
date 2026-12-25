/** Inpatient orders: what may be asked. Pure parsers. */
import { invalid } from './ipd-errors';
import { keyOf, MONEY_LIMITS } from './ipd-money.rules';
import { fields, idField, optionalText, text } from './ipd-setup.rules';
import { IPD_LIMITS, IPD_ORDER_LIMITS } from './ipd.config';

function flag(b: Record<string, unknown>, field: string): boolean {
  const value = b[field];
  if (value === undefined) return false;
  return typeof value === 'boolean' ? value : invalid(field, 'CHOICE_INVALID');
}

/** What every order carries, raised or moved from the outpatient list. */
function common(b: Record<string, unknown>) {
  return {
    doctorId: idField(b, 'doctorId'),
    note: optionalText(b, 'note', IPD_ORDER_LIMITS.noteMax),
    /** The person has seen "already ordered" and the other warnings and orders anyway. */
    confirm: flag(b, 'confirm'),
    idempotencyKey: keyOf(b),
  };
}

export function parseRaise(body: unknown) {
  const b = fields(body, ['items', 'doctorId', 'note', 'emergency', 'confirm', 'idempotencyKey']);
  const items = b.items;
  if (!Array.isArray(items) || items.length === 0) return invalid('items', 'REQUIRED');
  if (items.length > IPD_ORDER_LIMITS.itemsAtOnce) return invalid('items', 'TOO_MANY');
  if (
    !items.every((id) => typeof id === 'string' && IPD_LIMITS.idPattern.test(id)) ||
    new Set(items).size !== items.length
  ) {
    return invalid('items', 'CHOICE_INVALID');
  }
  return { ...common(b), items: items as string[], emergency: flag(b, 'emergency') };
}

export function parseMove(body: unknown) {
  const b = fields(body, ['orderId', 'doctorId', 'note', 'emergency', 'confirm', 'idempotencyKey']);
  return { ...common(b), orderId: idField(b, 'orderId'), emergency: flag(b, 'emergency') };
}

export function parseOrderReason(body: unknown) {
  const b = fields(body, ['reason']);
  return { reason: text(b, 'reason', MONEY_LIMITS.reasonMax) };
}

export type RaiseInput = ReturnType<typeof parseRaise>;
