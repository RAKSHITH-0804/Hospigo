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

describe('prescribed units for liquids and inhalers', () => {
  const syrup = { strength: '100 ml', unit: 'BOTTLE', unitsPerPack: 1 };
  const inhaler = { strength: '100 mcg per puff, 200 puffs', unit: 'PIECE', unitsPerPack: 1 };

  it('rounds the total millilitres up to whole bottles', () => {
    // 5 ml x 3 a day x 5 days = 75 ml: one 100 ml bottle; 10 ml x 3 x 5 = 150 ml: two bottles
    expect(prescribedUnits({ dose: '5 ml', frequency: 'TDS', duration: '5 days' }, syrup)).toBe(1);
    expect(prescribedUnits({ dose: '10 ml', frequency: 'TDS', duration: '5 days' }, syrup)).toBe(2);
  });

  it('rounds puffs up to whole inhalers', () => {
    expect(
      prescribedUnits({ dose: '2 puffs', frequency: 'Twice a day', duration: '7 days' }, inhaler),
    ).toBe(1);
    expect(
      prescribedUnits({ dose: '2 puffs', frequency: '1-1-1-1', duration: '1 month' }, inhaler),
    ).toBe(2);
  });

  it('gives null when the pack size is not written or the medicine is unknown', () => {
    const plain = { strength: null, unit: 'BOTTLE', unitsPerPack: 1 };
    expect(
      prescribedUnits({ dose: '5 ml', frequency: 'TDS', duration: '5 days' }, plain),
    ).toBeNull();
    expect(prescribedUnits({ dose: '5 ml', frequency: 'TDS', duration: '5 days' })).toBeNull();
    // a tablet is never measured in ml, even when the medicine has a strength in ml
    const tablet = { strength: '500 mg', unit: 'TABLET', unitsPerPack: 10 };
    expect(
      prescribedUnits({ dose: '5 ml', frequency: 'TDS', duration: '5 days' }, tablet),
    ).toBeNull();
  });

  it('still counts whole tablets exactly (15, 15 and 30 units)', () => {
    expect(
      prescribedUnits({ dose: '1 tablet', frequency: 'Once a day', duration: '15 days' }),
    ).toBe(15);
    expect(
      prescribedUnits({ dose: '1 tablet', frequency: 'Three times a day', duration: '10 days' }),
    ).toBe(30);
  });
});
