import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ExpiryDaysSettings, RxDaysSettings } from '@/components/pharmacy/settings/day-settings';
import { OrderSettings } from '@/components/pharmacy/settings/order-settings';
import { staffCopy } from '@/config/staff-copy';

const rxDaysMock = jest.fn();
const stockDaysMock = jest.fn();
const orderGetMock = jest.fn();
const orderSaveMock = jest.fn();

jest.mock('@/lib/pharmacy/rx-client', () => ({
  saveValidDays: (...a: unknown[]) => rxDaysMock(...a),
}));
jest.mock('@/lib/pharmacy/stock-client', () => ({
  saveStockSettings: (...a: unknown[]) => stockDaysMock(...a),
}));
jest.mock('@/lib/pharmacy/po-client', () => ({
  getOrderSettings: (...a: unknown[]) => orderGetMock(...a),
  saveOrderSettings: (...a: unknown[]) => orderSaveMock(...a),
}));

beforeEach(() => jest.clearAllMocks());

describe('Settings > Pharmacy > Prescriptions', () => {
  const copy = staffCopy.pharmacy.rx.settings;

  it('shows the current days, refuses a bad number without asking the API, and saves a good one', async () => {
    rxDaysMock.mockResolvedValue({ ok: true, data: { prescriptionValidDays: 5 } });
    render(<RxDaysSettings initial={3} />);
    const input = screen.getByLabelText(copy.label) as HTMLInputElement;
    expect(input.value).toBe('3');
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    expect(await screen.findByText(copy.invalid)).toBeTruthy();
    expect(rxDaysMock).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    await waitFor(() => expect(rxDaysMock).toHaveBeenCalledWith(5));
    expect(await screen.findByText(copy.saved)).toBeTruthy();
  });
});

describe('Settings > Pharmacy > Stock and expiry', () => {
  const copy = staffCopy.pharmacy.stock.settings;

  it('refuses a bad number and saves a good one', async () => {
    stockDaysMock.mockResolvedValue({ ok: true, data: { expiringSoonDays: 60 } });
    render(<ExpiryDaysSettings initial={90} />);
    const input = screen.getByLabelText(copy.label) as HTMLInputElement;
    expect(input.value).toBe('90');
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    expect(
      await screen.findByText(copy.invalid.replace('{min}', '1').replace('{max}', '730')),
    ).toBeTruthy();
    expect(stockDaysMock).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    await waitFor(() => expect(stockDaysMock).toHaveBeenCalledWith(60));
    expect(await screen.findByText(copy.saved)).toBeTruthy();
  });
});

describe('Settings > Pharmacy > Purchase orders', () => {
  const copy = staffCopy.pharmacy.orders.settings;

  it('loads the order settings, explains a bad format, and saves approval and format', async () => {
    orderGetMock.mockResolvedValue({
      ok: true,
      data: {
        poRequiresApproval: false,
        poNumberFormat: 'PO/{FY}/{SEQ}',
        poNumberFormatDefault: 'PO/{FY}/{SEQ}',
      },
    });
    orderSaveMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      code: 'PHARMACY_INVALID',
      reason: 'FORMAT_INVALID',
    });
    render(<OrderSettings />);
    const input = (await screen.findByLabelText(copy.format)) as HTMLInputElement;
    expect(input.value).toBe('PO/{FY}/{SEQ}');
    fireEvent.change(input, { target: { value: 'NOSEQ' } });
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    expect(await screen.findByText(copy.invalid)).toBeTruthy();
    orderSaveMock.mockResolvedValue({
      ok: true,
      data: {
        poRequiresApproval: true,
        poNumberFormat: 'ORD-{SEQ:4}',
        poNumberFormatDefault: 'PO/{FY}/{SEQ}',
      },
    });
    fireEvent.change(input, { target: { value: 'ORD-{SEQ:4}' } });
    fireEvent.click(screen.getByLabelText(copy.approval));
    fireEvent.click(screen.getByRole('button', { name: copy.save }));
    await waitFor(() =>
      expect(orderSaveMock).toHaveBeenLastCalledWith({
        poRequiresApproval: true,
        poNumberFormat: 'ORD-{SEQ:4}',
      }),
    );
    expect(await screen.findByText(copy.saved)).toBeTruthy();
  });
});
