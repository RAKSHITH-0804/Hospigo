import { oneIfOne } from '@/lib/pharmacy/plural';
import { staffCopy } from '@/config/staff-copy';

describe('oneIfOne', () => {
  it('puts the counted word in the singular for exactly one', () => {
    expect(oneIfOne('1 of 1 medicines still to give', 1)).toBe('1 of 1 medicine still to give');
    expect(oneIfOne('All 1 medicines dealt with', 1)).toBe('All 1 medicine dealt with');
    expect(oneIfOne('1 days left', 1)).toBe('1 day left');
    expect(oneIfOne('1 credit notes', 1)).toBe('1 credit note');
  });

  it('leaves every other number alone', () => {
    expect(oneIfOne('2 days left', 2)).toBe('2 days left');
    expect(oneIfOne('0 medicines', 0)).toBe('0 medicines');
  });

  it('the Rx card of a one-medicine prescription reads correctly', () => {
    const text = staffCopy.pharmacy.rx.card.lines.replace('{pending}', '1').replace('{total}', '1');
    expect(oneIfOne(text, 1)).toBe('1 of 1 medicine still to give');
  });
});
