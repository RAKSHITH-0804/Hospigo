import { localDate as visitLocalDate } from '../modules/opd-visits/opd-visits.service';
import { localDate as priceLocalDate } from '../modules/opd-prices/local-date';
import { resolvePeriodYear, zonedParts } from '../modules/patients/uhid.util';

/**
 * A business day is the HOSPITAL's day. These checks run with the process time zone on UTC (set in
 * jest.global-setup.cjs, like CI) at 20:00 UTC, when the hospital day (Asia/Kolkata, UTC+5:30) is
 * already the next day. A helper that read the machine zone or the UTC day would answer one day early.
 */
describe('the hospital day at 20:00 UTC', () => {
  const at = new Date('2026-12-01T20:00:00Z');
  const zone = 'Asia/Kolkata';

  it('runs with the process time zone on UTC', () => {
    expect(new Date(2026, 11, 1, 20, 0).getTimezoneOffset()).toBe(0);
    expect(at.toISOString().slice(0, 10)).toBe('2026-12-01'); // the UTC day: NOT the hospital day
  });

  it('both day helpers say 2 Dec for the hospital and agree with each other', () => {
    expect(priceLocalDate(at, zone)).toBe('2026-12-02');
    expect(visitLocalDate(at, zone).toISOString().slice(0, 10)).toBe('2026-12-02');
    expect(zonedParts(at, zone)).toMatchObject({
      year: 2026,
      month: 12,
      day: 2,
      hour: 1,
      minute: 30,
    });
  });

  it('the day changes at midnight of the hospital zone', () => {
    expect(priceLocalDate(new Date('2026-12-01T18:29:59Z'), zone)).toBe('2026-12-01');
    expect(priceLocalDate(new Date('2026-12-01T18:30:00Z'), zone)).toBe('2026-12-02');
  });

  it('the financial year changes with the hospital day, not the UTC day', () => {
    // 31 Mar 20:00 UTC is 1 Apr 01:30 in India: the new financial year (start month April) has begun
    const edge = new Date('2026-03-31T20:00:00Z');
    expect(resolvePeriodYear(edge, 'FINANCIAL_YEAR', 4, zone)).toBe(2026);
    expect(resolvePeriodYear(edge, 'FINANCIAL_YEAR', 4, 'UTC')).toBe(2025);
  });
});
