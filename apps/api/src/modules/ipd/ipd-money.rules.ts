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
  /** More payment modes than any hospital has. */
  modesMax: 20,
} as const;

/** One key for one money request: a double click or a retry cannot post twice. */
export function keyOf(b: Record<string, unknown>): string {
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

/** The split a person was shown (amount by payment mode) and a reference number for each mode that needs one. */
function parseSplit(b: Record<string, unknown>) {
  if (!Array.isArray(b.lines) || b.lines.length === 0 || b.lines.length > MONEY_LIMITS.modesMax) {
    return invalid('lines', 'REQUIRED');
  }
  const lines = new Map<string, number>();
  for (const entry of b.lines) {
    const line = fields(entry, ['modeCode', 'amountPaise']);
    lines.set(
      text(line, 'modeCode', MONEY_LIMITS.modeCodeMax),
      whole(line, 'amountPaise', 1, IPD_LIMITS.amountMax),
    );
  }
  const given = b.references ?? {};
  if (typeof given !== 'object' || Array.isArray(given)) return invalid('references', 'NOT_TEXT');
  const references = new Map<string, string>();
  for (const code of Object.keys(given)) {
    const value = optionalText(given as Record<string, unknown>, code, MONEY_LIMITS.referenceMax);
    if (value) references.set(code, value);
  }
  return { lines, references };
}

/** An approval: the split the approver was shown, the references, and an optional note. */
export function parseApproval(body: unknown) {
  const b = fields(body, ['lines', 'references', 'note']);
  return { ...parseSplit(b), note: optionalText(b, 'note', MONEY_LIMITS.reasonMax) };
}

/** A refund by one person: what is asked for and what is approved, in one window. */
export function parseDirectRefund(body: unknown) {
  const b = fields(body, ['amountPaise', 'reason', 'lines', 'references', 'idempotencyKey']);
  return {
    amountPaise: whole(b, 'amountPaise', 1, IPD_LIMITS.amountMax),
    reason: text(b, 'reason', MONEY_LIMITS.reasonMax),
    idempotencyKey: keyOf(b),
    ...parseSplit(b),
  };
}

/** The amount of a split that is only being looked at, from the address. */
export function parseAmountQuery(value: unknown): number {
  if (typeof value !== 'string' || value === '') return invalid('amountPaise', 'REQUIRED');
  if (!/^\d{1,10}$/.test(value)) return invalid('amountPaise', 'NOT_A_WHOLE_NUMBER');
  return whole({ amountPaise: Number(value) }, 'amountPaise', 1, IPD_LIMITS.amountMax);
}

export function parseRejection(body: unknown) {
  const b = fields(body, ['note']);
  return { note: text(b, 'note', MONEY_LIMITS.reasonMax) };
}
