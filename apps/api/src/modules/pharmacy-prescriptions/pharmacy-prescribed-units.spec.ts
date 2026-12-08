import { durationDays, prescribedUnits, timesPerDay } from './pharmacy-prescribed-units';

describe('prescribed units', () => {
  it('multiplies dose, times a day and days when all three can be read', () => {
    expect(
      prescribedUnits({ dose: '1 tablet', frequency: 'Twice a day', duration: '5 days' }),
    ).toBe(10);
    expect(prescribedUnits({ dose: '2 capsules', frequency: '1-0-1', duration: '1 week' })).toBe(
      28,
    );
    expect(prescribedUnits({ dose: '1', frequency: 'TDS', duration: '1 month' })).toBe(90);
    expect(prescribedUnits({ dose: '1 sachet', frequency: 'Once a day', duration: '3 days' })).toBe(
      3,
    );
  });

  it('gives null when any part cannot be read with certainty', () => {
    expect(
      prescribedUnits({ dose: '5 ml', frequency: 'Twice a day', duration: '5 days' }),
    ).toBeNull();
    expect(
      prescribedUnits({ dose: '1 tablet', frequency: 'Before food', duration: '5 days' }),
    ).toBeNull();
    expect(prescribedUnits({ dose: '1 tablet', frequency: 'SOS', duration: '5 days' })).toBeNull();
    expect(
      prescribedUnits({ dose: '1 tablet', frequency: 'Once a day', duration: 'till review' }),
    ).toBeNull();
    expect(
      prescribedUnits({ dose: '1/2 tablet', frequency: 'Once a day', duration: '5 days' }),
    ).toBeNull();
    expect(
      prescribedUnits({ dose: '0 tablet', frequency: 'Once a day', duration: '5 days' }),
    ).toBeNull();
  });

  it('reads the usual ways of writing a frequency and a duration', () => {
    expect(timesPerDay('1-1-1-1')).toBe(4);
    expect(timesPerDay('0-0-0')).toBeNull();
    expect(timesPerDay('Three times a day')).toBe(3);
    expect(timesPerDay('At night')).toBe(1);
    expect(durationDays('10 days')).toBe(10);
    expect(durationDays('2 weeks')).toBe(14);
    expect(durationDays('400 days')).toBeNull();
  });
});
