import type { IpdAdmissionSource } from '../../generated/prisma';
import { localDate, startOfLocalDay } from '../opd-prices/local-date';
import { invalid, ipdError, IpdErrorCode } from './ipd-errors';
import { fields, flag, idField, oneOf, optionalText, text } from './ipd-setup.rules';
import { parseOutsideDoctor } from './ipd-visiting.rules';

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
  /** How far a device clock may run ahead of the server. */
  aheadMinutes: 5,
  keyPattern: /^[A-Za-z0-9_-]{8,60}$/,
  phonePattern: /^\+?[0-9][0-9 -]{4,18}[0-9]$/,
} as const;

/** A moment written as an ISO instant with its zone; absent means "now" (null). */
export function moment(body: Record<string, unknown>, field: string, now: Date): Date | null {
  const value = body[field];
  if (value === undefined || value === null || value === '') return null;
  return instant(value, field, now);
}

/** Whether `at` is more than the hospital's number of days before `from`. */
const furtherBackThan = (at: Date, from: Date, days: number): boolean =>
  at.getTime() < from.getTime() - days * 86_400_000;

/** Refuses a time further back than the hospital allows; the refusal says how many days that is. */
export function withinBackDays(field: string, at: Date | null, from: Date, days: number): void {
  if (at && furtherBackThan(at, from, days)) {
    throw ipdError(400, IpdErrorCode.INVALID, { field, reason: 'DATE_TOO_OLD', maxDays: days });
  }
}

/**
 * A corrected admission time may be the hospital's number of days before the day the admission was ENTERED,
 * in days of the hospital's calendar. Never counted from the admission time itself, which may already be
 * back-dated: that would allow twice the number.
 */
export function withinCorrectionDays(at: Date, enteredAt: Date, days: number, zone: string): void {
  const entered = Date.parse(localDate(enteredAt, zone));
  const earliest = new Date(entered - days * 86_400_000).toISOString().slice(0, 10);
  // compared as instants: a year below 1000 would sort after this one as text
  if (at < startOfLocalDay(earliest, zone)) {
    throw ipdError(400, IpdErrorCode.INVALID, {
      field: 'at',
      reason: 'CORRECTION_TOO_EARLY',
      maxDays: days,
    });
  }
}

/** An ISO instant with its zone that is not in the future. */
function instant(value: unknown, field: string, now: Date): Date {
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

const DETAIL_FIELDS = [
  'source',
  'consultantId',
  'outsideDoctor',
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
] as const;

/** What can be typed at admission and corrected later. */
function detailsOf(b: Record<string, unknown>) {
  const attenderPhone = optionalText(b, 'attenderPhone', 20);
  if (attenderPhone !== null && !ADMISSION_LIMITS.phonePattern.test(attenderPhone)) {
    invalid('attenderPhone', 'PHONE_INVALID');
  }
  const insured = flag(b, 'insured');
  // a chosen doctor (staff or saved outside one), or a new outside doctor typed here
  const outside = b.outsideDoctor !== undefined && b.outsideDoctor !== null;
  if (outside && b.consultantId) invalid('consultantId', 'CHOICE_INVALID');
  return {
    source: oneOf<IpdAdmissionSource>(b, 'source', ADMISSION_SOURCES),
    consultantId: outside ? null : idField(b, 'consultantId'),
    outsideDoctor: outside ? parseOutsideDoctor(b.outsideDoctor) : null,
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
  };
}

export type AdmissionDetails = ReturnType<typeof detailsOf>;

export function parseAdmission(body: unknown, now: Date) {
  const b = fields(body, ['patientId', ...DETAIL_FIELDS, 'admittedAt', 'bedId', 'idempotencyKey']);
  const key = b.idempotencyKey;
  if (typeof key !== 'string' || !ADMISSION_LIMITS.keyPattern.test(key)) {
    invalid('idempotencyKey', 'REQUIRED');
  }
  return {
    patientId: idField(b, 'patientId'),
    ...detailsOf(b),
    admittedAt: moment(b, 'admittedAt', now),
    bedId: b.bedId === undefined || b.bedId === null ? null : idField(b, 'bedId'),
    idempotencyKey: key as string,
  };
}

/** The version the person was looking at: an edit made from an old screen is refused. */
function versionOf(b: Record<string, unknown>): number {
  const value = b.version;
  return Number.isInteger(value) && (value as number) >= 0
    ? (value as number)
    : invalid('version', 'REQUIRED');
}

export function parseDetails(body: unknown) {
  const b = fields(body, ['version', ...DETAIL_FIELDS]);
  return { version: versionOf(b), details: detailsOf(b) };
}

/** A change of the billing type after admission: always with why. */
export function parseBilling(body: unknown) {
  const b = fields(body, ['version', 'insured', 'insurerName', 'policyNumber', 'reason']);
  const insured = flag(b, 'insured');
  return {
    version: versionOf(b),
    billing: {
      isInsured: insured,
      insurerName: insured ? optionalText(b, 'insurerName', ADMISSION_LIMITS.insurerMax) : null,
      policyNumber: insured ? optionalText(b, 'policyNumber', ADMISSION_LIMITS.policyMax) : null,
    },
    reason: text(b, 'reason', ADMISSION_LIMITS.personMax * 2),
  };
}

/** The corrected admission time. How far back it may go depends on the recorded time (service). */
export function parseTimeCorrection(body: unknown, now: Date) {
  const b = fields(body, ['version', 'at', 'reason']);
  return {
    version: versionOf(b),
    at: instant(b.at, 'at', now),
    reason: text(b, 'reason', ADMISSION_LIMITS.personMax * 2),
  };
}

export function parseCancel(body: unknown) {
  const b = fields(body, ['reason']);
  return { reason: text(b, 'reason', ADMISSION_LIMITS.personMax * 2) };
}

/** Asking for a cancellation: why, and one key so that a second press makes no second request. */
export function parseCancelAsk(body: unknown) {
  const b = fields(body, ['reason', 'idempotencyKey']);
  const key = b.idempotencyKey;
  if (typeof key !== 'string' || !ADMISSION_LIMITS.keyPattern.test(key)) {
    invalid('idempotencyKey', 'REQUIRED');
  }
  return {
    reason: text(b, 'reason', ADMISSION_LIMITS.personMax * 2),
    idempotencyKey: key as string,
  };
}

/** An approval of a cancellation: a note is welcome, not needed. */
export function parseCancelDecision(body: unknown) {
  const b = fields(body, ['note']);
  return { note: optionalText(b, 'note', ADMISSION_LIMITS.personMax * 2) };
}

/** A refusal says why. */
export function parseCancelRefusal(body: unknown) {
  const b = fields(body, ['note']);
  return { note: text(b, 'note', ADMISSION_LIMITS.personMax * 2) };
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
