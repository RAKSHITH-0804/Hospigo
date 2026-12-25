import { render, screen } from '@testing-library/react';
import { ReceiveGoodsModal } from '@/components/pharmacy/receive-goods-modal';
import { staffCopy } from '@/config/staff-copy';
import { hospitalTodayIso } from '@/lib/dates/calendar';

const copy = staffCopy.pharmacy.stock.receive;
const box = () => screen.getByLabelText(copy.receivedOn) as HTMLInputElement;

describe('Receive goods: the day', () => {
  it("is the hospital's day as the stock list says it, never the device's", () => {
    render(<ReceiveGoodsModal today="2026-03-04" onClose={jest.fn()} onSaved={jest.fn()} />);
    expect(box().value).toBe('2026-03-04');
    expect(box().max).toBe('2026-03-04');
  });

  it('falls back to the business day when the list did not load', () => {
    render(<ReceiveGoodsModal onClose={jest.fn()} onSaved={jest.fn()} />);
    expect(box().value).toBe(hospitalTodayIso());
  });
});
