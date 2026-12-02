import { formatTypedDay, hospitalTodayIso, parseTypedDay } from './calendar';

describe('parseTypedDay', () => {
  it('accepts dd-mm-yyyy and dd/mm/yyyy', () => {
    expect(parseTypedDay('15-03-1990')).toBe('1990-03-15');
    expect(parseTypedDay('15/03/1990')).toBe('1990-03-15');
    expect(parseTypedDay('1-1-2000')).toBe('2000-01-01');
  });

  it('refuses invalid and future dates', () => {
    const today = hospitalTodayIso();
    expect(parseTypedDay('31-02-2020')).toBeNull();
    expect(parseTypedDay('15 03 1990')).toBeNull();
    expect(parseTypedDay('15-03-2099', today)).toBeNull();
    expect(formatTypedDay('1990-03-15')).toBe('15-03-1990');
  });
});
