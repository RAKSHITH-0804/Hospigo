/** The outside doctor list and its login links: pure parsers. */
import { invalid } from './ipd-errors';
import { fields, flag, idField, optionalText, text } from './ipd-setup.rules';
import { VISITING_LIMITS } from './ipd.config';

/**
 * One stored form of a phone number, so the same one is found again: digits only, without the Indian
 * country code or leading zero when what is left is a ten digit number.
 */
export function phoneDigits(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return invalid('outsidePhone', 'REQUIRED');
  if (!/^\+?[0-9][0-9 -]{4,18}[0-9]$/.test(value.trim())) {
    return invalid('outsidePhone', 'PHONE_INVALID');
  }
  const digits = value.replace(/\D/g, '');
  const local = /^(?:91|0)(\d{10})$/.exec(digits)?.[1] ?? digits;
  return local.length >= 6 && local.length <= 15 ? local : invalid('outsidePhone', 'PHONE_INVALID');
}

/** A new outside doctor, typed on the admission. Errors name the boxes of the screen. */
export function parseOutsideDoctor(value: unknown) {
  const b = fields(value, ['name', 'phone', 'registrationNo']);
  const named = { outsideName: b.name, outsideRegistration: b.registrationNo };
  return {
    name: text(named, 'outsideName', VISITING_LIMITS.nameMax),
    phone: phoneDigits(b.phone),
    registrationNo: optionalText(named, 'outsideRegistration', VISITING_LIMITS.registrationMax),
  };
}

export type OutsideDoctor = ReturnType<typeof parseOutsideDoctor>;

export function parseActive(body: unknown) {
  return { active: flag(fields(body, ['active']), 'active') };
}

export function parseLink(body: unknown) {
  return { userId: idField(fields(body, ['userId']), 'userId') };
}

export function parseUnlink(body: unknown) {
  return { reason: text(fields(body, ['reason']), 'reason', VISITING_LIMITS.reasonMax) };
}
