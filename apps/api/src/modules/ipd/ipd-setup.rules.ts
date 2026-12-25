import type { IpdWardGender } from '../../generated/prisma';
import { isRealDate } from '../opd-prices/local-date';
import { invalid } from './ipd-errors';
import { IPD_LIMITS } from './ipd.config';

export const WARD_GENDERS = ['ANYONE', 'MALE_ONLY', 'FEMALE_ONLY'] as const;

type Body = Record<string, unknown>;

/** The body must be an object holding only known fields. */
export function fields(body: unknown, allowed: readonly string[]): Body {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return invalid('body', 'NOT_AN_OBJECT');
  }
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) {
      return invalid(key, 'UNKNOWN_FIELD');
    }
  }
  return body as Body;
}

/** Control and direction characters and markup are never part of a name or a reason. */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069<>]/;

export function text(body: Body, field: string, max: number): string {
  const value = body[field];
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
    return invalid(field, 'REQUIRED');
  }
  if (typeof value !== 'string') return invalid(field, 'NOT_TEXT');
  if (UNSAFE.test(value)) return invalid(field, 'NOT_PLAIN_TEXT');
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed.length > max ? invalid(field, 'TOO_LONG') : trimmed;
}

export function optionalText(body: Body, field: string, max: number): string | null {
  const value = body[field];
  return value === undefined || value === null || (typeof value === 'string' && !value.trim())
    ? null
    : text(body, field, max);
}

export function whole(body: Body, field: string, min: number, max: number): number {
  const value = body[field];
  if (value === undefined || value === null) return invalid(field, 'REQUIRED');
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return invalid(field, 'NOT_A_WHOLE_NUMBER');
  }
  return value < min || value > max ? invalid(field, 'OUT_OF_RANGE') : value;
}

export const amount = (body: Body, field: string): number =>
  whole(body, field, 0, IPD_LIMITS.amountMax);

export function flag(body: Body, field: string): boolean {
  const value = body[field];
  return typeof value === 'boolean' ? value : invalid(field, 'NOT_TRUE_OR_FALSE');
}

export function oneOf<T extends string>(body: Body, field: string, allowed: readonly T[]): T {
  const value = body[field];
  return (allowed as readonly unknown[]).includes(value)
    ? (value as T)
    : invalid(field, 'CHOICE_INVALID');
}

export function idField(body: Body, field: string): string {
  const value = body[field];
  if (value === undefined || value === null || value === '') return invalid(field, 'REQUIRED');
  return typeof value === 'string' && IPD_LIMITS.idPattern.test(value)
    ? value
    : invalid(field, 'ID_INVALID');
}

export function date(body: Body, field: string): string {
  const value = body[field];
  if (value === undefined || value === null || value === '') return invalid(field, 'REQUIRED');
  return typeof value === 'string' && isRealDate(value) ? value : invalid(field, 'DATE_INVALID');
}

export function parseCategoryCreate(body: unknown) {
  const b = fields(body, ['name', 'ratePaise']);
  return { name: text(b, 'name', IPD_LIMITS.nameMax), ratePaise: amount(b, 'ratePaise') };
}

export function parseCategoryUpdate(body: unknown) {
  const b = fields(body, ['name', 'active']);
  const out = {
    ...(b.name !== undefined ? { name: text(b, 'name', IPD_LIMITS.nameMax) } : {}),
    ...(b.active !== undefined ? { isActive: flag(b, 'active') } : {}),
  };
  return Object.keys(out).length ? out : invalid('body', 'NOTHING_TO_CHANGE');
}

export function parseRate(body: unknown) {
  const b = fields(body, ['ratePaise', 'effectiveFrom']);
  return { ratePaise: amount(b, 'ratePaise'), effectiveFrom: date(b, 'effectiveFrom') };
}

export function parseWardCreate(body: unknown) {
  const b = fields(body, ['name', 'categoryId', 'gender', 'beds']);
  return {
    name: text(b, 'name', IPD_LIMITS.nameMax),
    categoryId: idField(b, 'categoryId'),
    gender: oneOf<IpdWardGender>(b, 'gender', WARD_GENDERS),
    beds: whole(b, 'beds', 1, IPD_LIMITS.bedsPerWardMax),
  };
}

export function parseWardBulk(body: unknown) {
  const b = fields(body, ['prefix', 'from', 'to', 'categoryId', 'gender', 'beds']);
  const from = whole(b, 'from', 1, IPD_LIMITS.bulkNumberMax);
  const to = whole(b, 'to', 1, IPD_LIMITS.bulkNumberMax);
  if (to < from) invalid('to', 'BEFORE_FROM');
  if (to - from + 1 > IPD_LIMITS.bulkWardsMax) invalid('to', 'TOO_MANY');
  // the prefix keeps a trailing space ("Room " gives "Room 1"), so it is not trimmed like a name
  const raw = typeof b.prefix === 'string' ? b.prefix.replace(/\s+/g, ' ').trimStart() : b.prefix;
  if (typeof raw !== 'string' || !raw) invalid('prefix', 'REQUIRED');
  if (UNSAFE.test(raw as string)) invalid('prefix', 'NOT_PLAIN_TEXT');
  if ((raw as string).length > IPD_LIMITS.prefixMax) invalid('prefix', 'TOO_LONG');
  return {
    prefix: raw as string,
    from,
    to,
    categoryId: idField(b, 'categoryId'),
    gender: oneOf<IpdWardGender>(b, 'gender', WARD_GENDERS),
    beds: whole(b, 'beds', 1, IPD_LIMITS.bedsPerWardMax),
  };
}

export function parseWardUpdate(body: unknown) {
  const b = fields(body, ['name', 'categoryId', 'gender', 'active']);
  const out = {
    ...(b.name !== undefined ? { name: text(b, 'name', IPD_LIMITS.nameMax) } : {}),
    ...(b.categoryId !== undefined ? { categoryId: idField(b, 'categoryId') } : {}),
    ...(b.gender !== undefined ? { gender: oneOf<IpdWardGender>(b, 'gender', WARD_GENDERS) } : {}),
    ...(b.active !== undefined ? { isActive: flag(b, 'active') } : {}),
  };
  return Object.keys(out).length ? out : invalid('body', 'NOTHING_TO_CHANGE');
}

export function parseBedAdd(body: unknown) {
  const b = fields(body, ['count']);
  return { count: whole(b, 'count', 1, IPD_LIMITS.bedsPerWardMax) };
}

export function parseBedUpdate(body: unknown) {
  const b = fields(body, ['active']);
  return { isActive: flag(b, 'active') };
}

export function parseSettings(body: unknown) {
  const b = fields(body, [
    'nursingChargePaise',
    'dutyDoctorChargePaise',
    'depositIpdPaise',
    'depositSurgeryPaise',
    'billAlertPaise',
  ]);
  return {
    nursingChargePaise: amount(b, 'nursingChargePaise'),
    dutyDoctorChargePaise: amount(b, 'dutyDoctorChargePaise'),
    depositIpdPaise: amount(b, 'depositIpdPaise'),
    depositSurgeryPaise: amount(b, 'depositSurgeryPaise'),
    billAlertPaise: amount(b, 'billAlertPaise'),
  };
}

/** A new inpatient procedure. The price is at least one paisa: a free one could never be charged. */
export function parseProcedureCreate(body: unknown) {
  const b = fields(body, ['code', 'name', 'pricePaise', 'effectiveFrom']);
  const code = text(b, 'code', IPD_LIMITS.codeMax);
  if (!IPD_LIMITS.codePattern.test(code)) invalid('code', 'CODE_INVALID');
  return {
    code,
    name: text(b, 'name', IPD_LIMITS.itemNameMax),
    pricePaise: whole(b, 'pricePaise', 1, IPD_LIMITS.amountMax),
    effectiveFrom: date(b, 'effectiveFrom'),
  };
}

export function parseProcedureUpdate(body: unknown) {
  const b = fields(body, ['name', 'active']);
  const out = {
    ...(b.name !== undefined ? { name: text(b, 'name', IPD_LIMITS.itemNameMax) } : {}),
    ...(b.active !== undefined ? { active: flag(b, 'active') } : {}),
  };
  return Object.keys(out).length ? out : invalid('body', 'NOTHING_TO_CHANGE');
}

export function parseProcedurePrice(body: unknown) {
  const b = fields(body, ['pricePaise', 'effectiveFrom']);
  return {
    pricePaise: whole(b, 'pricePaise', 1, IPD_LIMITS.amountMax),
    effectiveFrom: date(b, 'effectiveFrom'),
  };
}

/** The refund alone limit. Null must be sent to remove it: a missing field never does. */
export function parseRefundLimit(body: unknown): { limitPaise: number | null } {
  const b = fields(body, ['limitPaise']);
  return { limitPaise: b.limitPaise === null ? null : amount(b, 'limitPaise') };
}
