import { readableDose, readableDuration, readableFrequency, readableRx } from './rx-readable';

describe('readable prescription text', () => {
  it('says bare numbers in words, with the unit of the medicine', () => {
    const line = { dose: '1', frequency: '1', duration: '15', totalDose: '15 tablets' };
    expect(readableRx(line)).toBe('1 tablet, 1 time a day, 15 days');
    expect(readableRx({ ...line, dose: '2', frequency: '3', duration: '1' })).toBe(
      '2 tablets, 3 times a day, 1 day',
    );
  });
  it('says "units" when the medicine unit is not known', () => {
    expect(readableDose({ dose: '2', frequency: '1', duration: '5' })).toBe('2 units');
  });
  it('leaves the doctor’s own words alone', () => {
    const words = { dose: '1 tablet', frequency: 'Once a day', duration: '15 days' };
    expect(readableDose(words)).toBe('1 tablet');
    expect(readableFrequency(words)).toBe('Once a day');
    expect(readableDuration(words)).toBe('15 days');
  });
});
