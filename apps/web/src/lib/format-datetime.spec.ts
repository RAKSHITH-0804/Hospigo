import { opdWebConfig } from '@/config/opd';
import { patientsWebConfig } from '@/config/patients';
import { EMPTY_VALUE } from '@/lib/patients/format';
import {
  formatClock,
  formatDate,
  formatDateAndTime,
  formatDateTime,
  formatDateTimeLong,
  hospitalDayBoundary,
} from '@/lib/format-datetime';

describe('format-datetime (fixed locale and hospital time zone)', () => {
  const iso = '2026-11-16T04:33:29.000Z';

  it('formatDateTime uses the hospital zone and the configured locale', () => {
    const expected = new Intl.DateTimeFormat(patientsWebConfig.dateLocale, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: opdWebConfig.reportTimeZone,
    }).format(new Date(iso));
    expect(formatDateTime(iso)).toBe(expected);
  });

  it('formatDateTimeLong includes seconds and stays stable for the same instant', () => {
    const a = formatDateTimeLong(iso);
    const b = formatDateTimeLong(iso);
    expect(a).toBe(b);
    expect(a).toMatch(/29/);
  });

  it('formatClock uses the hospital zone', () => {
    const date = new Date(iso);
    const expected = new Intl.DateTimeFormat(patientsWebConfig.dateLocale, {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: opdWebConfig.reportTimeZone,
    }).format(date);
    expect(formatClock(date)).toBe(expected);
  });

  it('empty or bad values become the empty glyph', () => {
    expect(formatDateTime(null)).toBe(EMPTY_VALUE);
    expect(formatDateTime('not-a-date')).toBe(EMPTY_VALUE);
    expect(formatDateTimeLong(undefined)).toBe(EMPTY_VALUE);
    expect(formatClock(new Date('nope'))).toBe(EMPTY_VALUE);
  });
});

describe('formatDate (Indian order DD/MM/YYYY)', () => {
  it('rewrites a plain date as it stands, whatever the zone', () => {
    expect(formatDate('2031-12-31')).toBe('31/12/2031');
    expect(formatDate('2026-01-05')).toBe('05/01/2026');
  });
  it('shows a timestamp as the day it is in the hospital zone (late evening UTC is the next day in India)', () => {
    expect(formatDate('2026-12-08T20:00:00.000Z')).toBe('09/12/2026');
  });
  it('gives the empty mark for nothing or rubbish', () => {
    expect(formatDate(null)).toBe(EMPTY_VALUE);
    expect(formatDate('not a date')).toBe(EMPTY_VALUE);
  });
  it('adds the clock time for a timestamp', () => {
    expect(formatDateAndTime('2026-12-08T04:00:00.000Z')).toMatch(/^08\/12\/2026 \d{2}:\d{2}/);
  });
});

describe('hospitalDayBoundary', () => {
  it('is the start and the end of the hospital day as instants (India is UTC+5:30)', () => {
    expect(hospitalDayBoundary('2026-12-08', 'start', 'Asia/Kolkata')).toBe(
      '2026-12-07T18:30:00.000Z',
    );
    expect(hospitalDayBoundary('2026-12-08', 'end', 'Asia/Kolkata')).toBe(
      '2026-12-08T18:29:59.999Z',
    );
  });
  it('gives nothing for a value that is not a day', () => {
    expect(hospitalDayBoundary('08/12/2026', 'start', 'Asia/Kolkata')).toBe('');
  });
});
