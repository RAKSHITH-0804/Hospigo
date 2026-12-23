import { ADMISSION_LIMITS } from './ipd-admission.rules';
import { invalid } from './ipd-errors';
import { date, fields, optionalText, text, whole } from './ipd-setup.rules';
import { IPD_LIMITS } from './ipd.config';

export const MONEY_LIMITS = {
  descriptionMax: 120,
  reasonMax: 160,
  quantityMax: 1000,
  modeCodeMax: 40,
  referenceMax: 64,
} as const;

/** One key for one money request: a double click or a retry cannot post twice. */
function keyOf(b: Record<string, unknown>): string {
  const key = b.idempotencyKey;
  return typeof key === 'string' && ADMISSION_LIMITS.keyPattern.test(key)
    ? key
    : invalid('idempotencyKey', 'REQUIRED');
}

export function parseCharge(body: unknown) {
  const b = fields(body, ['description', 'quantity', 'unitPricePaise', 'date', 'idempotencyKey']);
  const input = {
    description: text(b, 'description', MONEY_LIMITS.descriptionMax),
    quantity: whole(b, 'quantity', 1, MONEY_LIMITS.quantityMax),
    unitPricePaise: whole(b, 'unitPricePaise', 1, IPD_LIMITS.amountMax),
    date: date(b, 'date'),
    idempotencyKey: keyOf(b),
  };
  // whole paise times a whole number: no rounding anywhere
  const amountPaise = input.quantity * input.unitPricePaise;
  if (amountPaise > IPD_LIMITS.amountMax) return invalid('quantity', 'OUT_OF_RANGE');
  return { ...input, amountPaise };
}

export function parseReversal(body: unknown) {
  const b = fields(body, ['reason', 'idempotencyKey']);
  return { reason: text(b, 'reason', MONEY_LIMITS.reasonMax), idempotencyKey: keyOf(b) };
}

export function parseDiscount(body: unknown) {
  const b = fields(body, ['amountPaise', 'reason', 'idempotencyKey']);
  return {
    amountPaise: whole(b, 'amountPaise', 1, IPD_LIMITS.amountMax),
    reason: text(b, 'reason', MONEY_LIMITS.reasonMax),
    idempotencyKey: keyOf(b),
  };
}

/** A deposit: one amount in one payment mode (the database checks the mode and its reference again). */
export function parseDeposit(body: unknown) {
  const b = fields(body, ['amountPaise', 'paymentModeCode', 'referenceNo', 'idempotencyKey']);
  return {
    amountPaise: whole(b, 'amountPaise', 1, IPD_LIMITS.amountMax),
    paymentModeCode: text(b, 'paymentModeCode', MONEY_LIMITS.modeCodeMax),
    referenceNo: optionalText(b, 'referenceNo', MONEY_LIMITS.referenceMax),
    idempotencyKey: keyOf(b),
  };
}

export function parseRefundRequest(body: unknown) {
  const b = fields(body, ['amountPaise', 'reason', 'idempotencyKey']);
  return {
    amountPaise: whole(b, 'amountPaise', 1, IPD_LIMITS.amountMax),
    reason: text(b, 'reason', MONEY_LIMITS.reasonMax),
    idempotencyKey: keyOf(b),
  };
}

/** An approval: a reference number for each payment mode that needs one, and an optional note. */
export function parseApproval(body: unknown) {
  const b = fields(body, ['references', 'note']);
  const given = b.references ?? {};
  if (typeof given !== 'object' || Array.isArray(given)) return invalid('references', 'NOT_TEXT');
  const references = new Map<string, string>();
  for (const code of Object.keys(given)) {
    const value = optionalText(given as Record<string, unknown>, code, MONEY_LIMITS.referenceMax);
    if (value) references.set(code, value);
  }
  return { references, note: optionalText(b, 'note', MONEY_LIMITS.reasonMax) };
}

export function parseRejection(body: unknown) {
  const b = fields(body, ['note']);
  return { note: text(b, 'note', MONEY_LIMITS.reasonMax) };
}
