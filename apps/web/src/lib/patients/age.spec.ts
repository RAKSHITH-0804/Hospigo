import { ageFromDob, formatAgeParts, formatDobInput, isoToDisplayDate, parseDobText } from './age';

const units = { year: 'y', month: 'm', day: 'd' };
const age = (dob: string, today: string) => {
  const parts = ageFromDob(dob, today);
  return parts && formatAgeParts(parts, units);
};

describe('formatDobInput (the typed digits become dd-mm-yyyy)', () => {
  it('adds the dashes while typing and keeps at most 8 digits', () => {
    expect(formatDobInput('1')).toBe('1');
    expect(formatDobInput('10')).toBe('10');
    expect(formatDobInput('100')).toBe('10-0');
    expect(formatDobInput('1005')).toBe('10-05');
    expect(formatDobInput('10052')).toBe('10-05-2');
    expect(formatDobInput('10052006')).toBe('10-05-2006');
    expect(formatDobInput('1005200612345')).toBe('10-05-2006');
  });

  it('accepts dd/mm/yyyy, dd-mm-yyyy and spaces: only the digits count', () => {
    expect(formatDobInput('10/05/2006')).toBe('10-05-2006');
    expect(formatDobInput('10-05-2006')).toBe('10-05-2006');
    expect(formatDobInput(' 10 05 2006 ')).toBe('10-05-2006');
    expect(formatDobInput('ab')).toBe('');
    expect(formatDobInput('')).toBe('');
  });
});

describe('parseDobText', () => {
  const today = '2026-12-10';
  it('a real date gives the iso date; dd/mm/yyyy works too', () => {
    expect(parseDobText('10-05-2006', today)).toEqual({ status: 'ok', iso: '2006-05-10' });
    expect(parseDobText('10/05/2006', today)).toEqual({ status: 'ok', iso: '2006-05-10' });
  });

  it('empty and half-typed texts are told apart from wrong dates', () => {
    expect(parseDobText('', today)).toEqual({ status: 'empty' });
    expect(parseDobText('   ', today)).toEqual({ status: 'empty' });
    expect(parseDobText('10-05', today)).toEqual({ status: 'incomplete' });
    expect(parseDobText('10-05-20', today)).toEqual({ status: 'incomplete' });
  });

  it('refuses dates that do not exist (day, month, 29 February of a normal year)', () => {
    for (const text of [
      '31-04-2020',
      '00-05-2020',
      '32-01-2020',
      '10-13-2020',
      '10-00-2020',
      '29-02-2023',
    ]) {
      expect(parseDobText(text, today)).toEqual({ status: 'invalid' });
    }
  });

  it('accepts 29 February of a leap year', () => {
    expect(parseDobText('29-02-2024', today)).toEqual({ status: 'ok', iso: '2024-02-29' });
    expect(parseDobText('29-02-2000', today)).toEqual({ status: 'ok', iso: '2000-02-29' });
    expect(parseDobText('29-02-1900', today)).toEqual({ status: 'invalid' });
  });

  it('rejects the future, accepts today', () => {
    expect(parseDobText('11-12-2026', today)).toEqual({ status: 'future' });
    expect(parseDobText('10-01-2027', today)).toEqual({ status: 'future' });
    expect(parseDobText('10-12-2026', today)).toEqual({ status: 'ok', iso: '2026-12-10' });
  });

  it('refuses an impossible age (more than 150 years)', () => {
    expect(parseDobText('01-01-1870', today)).toEqual({ status: 'invalid' });
    expect(parseDobText('01-01-1900', today).status).toBe('ok');
  });
});

describe('ageFromDob (years, months, days)', () => {
  it('the design example: 10-05-2006 on 10-12-2026 is 20 y 7 m 0 d', () => {
    expect(age('2006-05-10', '2026-12-10')).toBe('20 y 7 m 0 d');
  });

  it('born today is 0 y 0 m 0 d; born tomorrow (the future) gives nothing', () => {
    expect(age('2026-12-10', '2026-12-10')).toBe('0 y 0 m 0 d');
    expect(ageFromDob('2026-12-11', '2026-12-10')).toBeNull();
  });

  it('borrows from the month when the day is not reached yet', () => {
    // 20 Jan to 10 Mar: one whole month (to 20 Feb) and 18 days (2026 is not a leap year)
    expect(age('2026-01-20', '2026-03-10')).toBe('0 y 1 m 18 d');
    // 25 Dec to 10 Jan: 0 months, 16 days
    expect(age('2025-12-25', '2026-01-10')).toBe('0 y 0 m 16 d');
  });

  it('borrows from the year when the month is not reached yet', () => {
    expect(age('2000-11-15', '2026-03-10')).toBe('25 y 3 m 23 d');
  });

  it('a leap day: the birthday falls on 28 February in a normal year, so 1 March is the next day', () => {
    expect(age('2004-02-29', '2025-02-27')).toBe('20 y 11 m 29 d');
    expect(age('2004-02-29', '2025-02-28')).toBe('21 y 0 m 0 d');
    expect(age('2004-02-29', '2025-03-01')).toBe('21 y 0 m 1 d');
    expect(age('2004-02-29', '2028-02-29')).toBe('24 y 0 m 0 d');
    expect(age('2004-02-29', '2028-02-28')).toBe('23 y 11 m 30 d');
    expect(age('2004-02-29', '2024-02-29')).toBe('20 y 0 m 0 d');
  });

  it('a month the day does not exist in (31 January to 1 March of a leap year)', () => {
    expect(age('2020-01-31', '2020-03-01')).toBe('0 y 1 m 1 d');
    expect(age('2021-01-31', '2021-03-01')).toBe('0 y 1 m 1 d');
    expect(age('2020-01-31', '2020-02-29')).toBe('0 y 1 m 0 d');
    expect(age('2020-01-31', '2020-02-28')).toBe('0 y 0 m 28 d');
  });

  it('the last day before a birthday and the birthday itself', () => {
    expect(age('2006-05-10', '2026-05-09')).toBe('19 y 11 m 29 d');
    expect(age('2006-05-10', '2026-05-10')).toBe('20 y 0 m 0 d');
  });

  it('a newborn and a baby of a few days', () => {
    expect(age('2026-12-05', '2026-12-10')).toBe('0 y 0 m 5 d');
    expect(age('2026-11-30', '2026-12-10')).toBe('0 y 0 m 10 d');
  });
});

describe('isoToDisplayDate', () => {
  it('shows yyyy-mm-dd as dd-mm-yyyy', () => {
    expect(isoToDisplayDate('2026-12-10')).toBe('10-12-2026');
    expect(isoToDisplayDate('2026-12-10T05:00:00.000Z')).toBe('10-12-2026');
    expect(isoToDisplayDate(null)).toBe('');
    expect(isoToDisplayDate('x')).toBe('');
  });
});
