import {
  addMonths,
  clampDay,
  formatTyped,
  joinValue,
  parseTyped,
  parseTypedClock,
  splitValue,
} from '@/lib/dates/date-time';
import { hospitalNowLocal } from '@/lib/format-datetime';

const names = { am: 'AM', pm: 'PM' };

describe('typed date and time', () => {
  it('reads a date as dd-mm-yyyy and refuses a day that does not exist', () => {
    expect(parseTyped('24-12-2026', false)).toBe('2026-12-24');
    expect(parseTyped('4/1/2027', false)).toBe('2027-01-04');
    expect(parseTyped('30-02-2027', false)).toBeNull();
    expect(parseTyped('24-12-26', false)).toBeNull();
    expect(parseTyped('   ', false)).toBe('');
  });

  it('reads dd-mm-yyyy hh:mm on the 24 hour clock, or with AM or PM', () => {
    expect(parseTyped('24-12-2026 14:30', true)).toBe('2026-12-24T14:30');
    expect(parseTyped('24-12-2026 2:30 pm', true)).toBe('2026-12-24T14:30');
    expect(parseTyped('24-12-2026 02.30PM', true)).toBe('2026-12-24T14:30');
    expect(parseTyped('24-12-2026 12:05 am', true)).toBe('2026-12-24T00:05');
    expect(parseTyped('24-12-2026 12:05 p.m.', true)).toBe('2026-12-24T12:05');
    // without AM or PM the hour is the 24 hour one, and the box then shows which was understood
    expect(parseTyped('24-12-2026 02:30', true)).toBe('2026-12-24T02:30');
  });

  it('refuses half a date and time, and hours or minutes that do not exist', () => {
    for (const bad of [
      '24-12-2026',
      '14:30',
      '24-12-2026 14',
      '24-12-2026 14:3',
      '24-12-2026 24:00',
      '24-12-2026 10:60',
      '24-12-2026 14:30 pm',
      '24-12-2026 0:30 am',
    ]) {
      expect([bad, parseTyped(bad, true)]).toEqual([bad, null]);
    }
    expect(parseTyped('', true)).toBe('');
    expect(parseTyped('24-12-2026 14:30', false)).toBeNull();
    expect(parseTypedClock('7:05')).toEqual({ hour: 7, minute: 5 });
  });

  it('shows a value the way it is typed, with AM or PM', () => {
    expect(formatTyped('2026-12-24', false, names)).toBe('24-12-2026');
    expect(formatTyped('2026-12-24T00:05', true, names)).toBe('24-12-2026 12:05 AM');
    expect(formatTyped('2026-12-24T12:00', true, names)).toBe('24-12-2026 12:00 PM');
    expect(formatTyped('2026-12-24T23:59', true, names)).toBe('24-12-2026 11:59 PM');
    expect(formatTyped('', true, names)).toBe('');
    expect(splitValue('2026-12-24T09:07')).toEqual({
      day: '2026-12-24',
      clock: { hour: 9, minute: 7 },
    });
    expect(joinValue('2026-12-24', { hour: 9, minute: 7 })).toBe('2026-12-24T09:07');
  });

  it('moves by months without leaving the month, and keeps a day inside its limits', () => {
    expect(addMonths('2027-03-31', -1)).toBe('2027-02-28');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(clampDay('2026-12-30', '2026-12-01', '2026-12-24')).toBe('2026-12-24');
    expect(clampDay('2026-11-01', '2026-12-01')).toBe('2026-12-01');
    expect(clampDay('2026-12-05')).toBe('2026-12-05');
  });

  it('counts "now" on the hospital clock, not the device clock', () => {
    const at = new Date('2026-12-23T20:00:00.000Z');
    expect(hospitalNowLocal(at, 'Asia/Kolkata')).toBe('2026-12-24T01:30');
    expect(hospitalNowLocal(at, 'UTC')).toBe('2026-12-23T20:00');
  });
});
