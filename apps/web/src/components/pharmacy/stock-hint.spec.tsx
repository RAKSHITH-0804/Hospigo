import { render, screen, waitFor } from '@testing-library/react';
import { StockHint } from '@/components/pharmacy/stock-hint';
import { staffCopy } from '@/config/staff-copy';
import type { Availability } from '@/lib/pharmacy/availability-client';

const availabilityMock = jest.fn();
jest.mock('@/lib/pharmacy/availability-client', () => ({
  getAvailability: (...a: unknown[]) => availabilityMock(...a),
}));

const copy = staffCopy.pharmacy.availability;
const item = (over: Partial<Availability> = {}): Availability => ({
  medicineId: 'm1',
  availableUnits: 70,
  available: { boxes: 1, packs: 2, units: 0 },
  inStock: true,
  offForBranch: false,
  unit: 'TABLET',
  packUnit: 'STRIP',
  unitsPerPack: 10,
  packsPerBox: 5,
  ...over,
});
const ok = (items: Availability[]) => ({ ok: true, data: { today: '2026-12-05', items } });

beforeEach(() => availabilityMock.mockReset());

describe('StockHint', () => {
  it('shows the quantity in boxes, strips and units, after a short "checking" line', async () => {
    availabilityMock.mockResolvedValue(ok([item()]));
    render(<StockHint medicineId="m1" />);
    expect(screen.getByText(copy.checking)).toBeTruthy();
    expect(await screen.findByText(/In stock here: 1 box · 2 strips/)).toBeTruthy();
    expect(availabilityMock).toHaveBeenCalledWith(['m1'], expect.any(AbortSignal));
  });

  it('says Not in stock here, and Switched off in this branch', async () => {
    availabilityMock.mockResolvedValue(
      ok([
        item({ availableUnits: 0, available: { boxes: 0, packs: 0, units: 0 }, inStock: false }),
      ]),
    );
    const first = render(<StockHint medicineId="m1" />);
    expect(await screen.findByText(copy.none)).toBeTruthy();
    first.unmount();
    availabilityMock.mockResolvedValue(
      ok([item({ availableUnits: 0, inStock: false, offForBranch: true })]),
    );
    render(<StockHint medicineId="m1" />);
    expect(await screen.findByText(copy.off)).toBeTruthy();
  });

  it('a failure or a missing answer never blocks: a calm line', async () => {
    availabilityMock.mockResolvedValue({ ok: false, status: 500, code: 'UNAVAILABLE' });
    const first = render(<StockHint medicineId="m1" />);
    expect(await screen.findByText(copy.failed)).toBeTruthy();
    first.unmount();
    availabilityMock.mockResolvedValue(ok([]));
    render(<StockHint medicineId="m1" />);
    expect(await screen.findByText(copy.failed)).toBeTruthy();
  });

  it('asks again when the medicine changes, and ignores the answer of the old one', async () => {
    let resolveFirst: (v: unknown) => void = () => undefined;
    availabilityMock.mockImplementationOnce(
      () => new Promise((resolve) => (resolveFirst = resolve)),
    );
    availabilityMock.mockResolvedValueOnce(
      ok([
        item({ medicineId: 'm2', availableUnits: 5, available: { boxes: 0, packs: 0, units: 5 } }),
      ]),
    );
    const view = render(<StockHint medicineId="m1" />);
    view.rerender(<StockHint medicineId="m2" />);
    expect(await screen.findByText(/In stock here: 5 /)).toBeTruthy();
    resolveFirst(ok([item({ medicineId: 'm1' })]));
    await waitFor(() => expect(availabilityMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/1 box/)).toBeNull();
  });
});
