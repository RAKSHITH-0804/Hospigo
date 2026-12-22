import type { IpdAdmissionSource } from '../../generated/prisma';
import { invalid } from './ipd-errors';
import { fields, flag, idField, oneOf, optionalText, text } from './ipd-setup.rules';

export const ADMISSION_SOURCES = [
  'OPD',
  'EMERGENCY',
  'ROUTINE',
  'REFERRAL_HOSPITAL',
  'OUTSIDE_DOCTOR',
] as const;

export const ADMISSION_LIMITS = {
  reasonMax: 500,
  personMax: 80,
  relationMax: 40,
  addressMax: 200,
  insurerMax: 80,
  policyMax: 40,
  searchMax: 60,
  pageSize: 25,
  /** How long ago an admission or a move may be dated, in days. */
  backDays: 30,
  /** How far a device clock may run ahead of the server. */
  aheadMinutes: 5,
  keyPattern: /^[A-Za-z0-9_-]{8,60}$/,
  phonePattern: /^\+?[0-9][0-9 -]{4,18}[0-9]$/,
} as const;

/** A moment written as an ISO instant with its zone; absent means "now" (null). */
export function moment(body: Record<string, unknown>, field: string, now: Date): Date | null {
  const value = body[field];
  if (value === undefined || value === null || value === '') return null;
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)
  ) {
    return invalid(field, 'DATE_INVALID');
  }
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return invalid(field, 'DATE_INVALID');
  if (at.getTime() > now.getTime() + ADMISSION_LIMITS.aheadMinutes * 60_000) {
    return invalid(field, 'DATE_IN_FUTURE');
  }
  if (at.getTime() < now.getTime() - ADMISSION_LIMITS.backDays * 86_400_000) {
    return invalid(field, 'DATE_TOO_OLD');
  }
  // a device clock a few minutes fast means "now"
  return at > now ? now : at;
}

/**
 * A time typed in a box has no seconds: when it falls in the same minute as the thing it must not be
 * before (the admission, the last move, the last person leaving the bed), it is that moment.
 */
export function notBefore(at: Date, boundary: Date): Date {
  const minute = (d: Date) => Math.floor(d.getTime() / 60_000);
  return at < boundary && minute(at) === minute(boundary) ? boundary : at;
}

export function parseAdmission(body: unknown, now: Date) {
  const b = fields(body, [
    'patientId',
    'source',
    'consultantId',
    'reason',
    'referredBy',
    'mlc',
    'insured',
    'insurerName',
    'policyNumber',
    'attenderName',
    'attenderRelation',
    'attenderPhone',
    'attenderAddress',
    'admittedAt',
    'bedId',
    'idempotencyKey',
  ]);
  const key = b.idempotencyKey;
  if (typeof key !== 'string' || !ADMISSION_LIMITS.keyPattern.test(key)) {
    invalid('idempotencyKey', 'REQUIRED');
  }
  const attenderPhone = optionalText(b, 'attenderPhone', 20);
  if (attenderPhone !== null && !ADMISSION_LIMITS.phonePattern.test(attenderPhone)) {
    invalid('attenderPhone', 'PHONE_INVALID');
  }
  const insured = flag(b, 'insured');
  return {
    patientId: idField(b, 'patientId'),
    source: oneOf<IpdAdmissionSource>(b, 'source', ADMISSION_SOURCES),
    consultantId: idField(b, 'consultantId'),
    reason: text(b, 'reason', ADMISSION_LIMITS.reasonMax),
    referredBy: optionalText(b, 'referredBy', ADMISSION_LIMITS.personMax),
    isMlc: flag(b, 'mlc'),
    isInsured: insured,
    insurerName: insured ? optionalText(b, 'insurerName', ADMISSION_LIMITS.insurerMax) : null,
    policyNumber: insured ? optionalText(b, 'policyNumber', ADMISSION_LIMITS.policyMax) : null,
    attenderName: optionalText(b, 'attenderName', ADMISSION_LIMITS.personMax),
    attenderRelation: optionalText(b, 'attenderRelation', ADMISSION_LIMITS.relationMax),
    attenderPhone,
    attenderAddress: optionalText(b, 'attenderAddress', ADMISSION_LIMITS.addressMax),
    admittedAt: moment(b, 'admittedAt', now),
    bedId: b.bedId === undefined || b.bedId === null ? null : idField(b, 'bedId'),
    idempotencyKey: key as string,
  };
}

export function parseAllot(body: unknown, now: Date) {
  const b = fields(body, ['bedId', 'at']);
  return { bedId: idField(b, 'bedId'), at: moment(b, 'at', now) };
}

export function parseTransfer(body: unknown, now: Date) {
  const b = fields(body, ['bedId', 'fromBedId', 'at', 'reason']);
  return {
    bedId: idField(b, 'bedId'),
    // the bed the person saw the patient in: a move made from an old screen is refused
    fromBedId: idField(b, 'fromBedId'),
    at: moment(b, 'at', now),
    reason: text(b, 'reason', ADMISSION_LIMITS.personMax * 2),
  };
}
