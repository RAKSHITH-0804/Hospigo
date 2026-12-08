/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { staffCopy } from '@/config/staff-copy';
import type { OfferRow, OfferView } from '@/lib/pharmacy/offers-types';
import { OffersScreen } from './offers-screen';

const getMock = jest.fn();
const sendMock = jest.fn();
jest.mock('@/lib/pharmacy/billing-api', () => ({
  billingGet: (...a: unknown[]) => getMock(...a),
  billingSend: (...a: unknown[]) => sendMock(...a),
}));
jest.mock('@/lib/pharmacy/client', () => ({
  listMedicines: jest.fn().mockResolvedValue({ ok: true, data: { items: [] } }),
}));

const copy = staffCopy.pharmacy.billing.offers;
const row: OfferRow = {
  id: 'o1',
  name: 'Monsoon saving',
  kind: 'PERCENT',
  value: 1000,
  mode: 'COUPON',
  couponCode: 'MONSOON10',
  validFrom: '2026-12-07T18:30:00.000Z',
  validTo: '2027-01-06T18:29:59.999Z',
  active: true,
};
const page = (items: OfferRow[]) => ({ page: 1, pageSize: 25, total: items.length, items });

beforeEach(() => {
  getMock.mockReset();
  sendMock.mockReset();
});

describe('OffersScreen', () => {
  it('lists an offer with its discount, the Indian dates of the hospital day and the coupon', () => {
    render(<OffersScreen initial={page([row])} />);
    expect(screen.getByText('10% off')).toBeTruthy();
    expect(document.body.textContent).toContain('08/12/2026 to 06/01/2027');
    expect(screen.getByText('Coupon MONSOON10')).toBeTruthy();
  });

  it('sends a percent as basis points and the days as the start and end of the hospital day', async () => {
    sendMock.mockResolvedValue({ ok: true, data: { id: 'o2' } });
    getMock.mockResolvedValue({ ok: true, data: page([]) });
    render(<OffersScreen initial={page([])} />);
    fireEvent.click(screen.getByTestId('pb-offer-add'));
    fireEvent.change(screen.getByLabelText(new RegExp(`^${copy.form.name}`)), {
      target: { value: 'Winter saving' },
    });
    fireEvent.change(screen.getByTestId('pb-offer-percent'), { target: { value: '12.5' } });
    fireEvent.change(screen.getByTestId('pb-offer-from'), { target: { value: '2026-12-08' } });
    fireEvent.change(screen.getByTestId('pb-offer-to'), { target: { value: '2027-01-06' } });
    fireEvent.click(screen.getByTestId('pb-offer-save'));
    await waitFor(() => expect(sendMock).toHaveBeenCalled());
    expect(sendMock.mock.calls[0]).toEqual([
      'POST',
      'offers',
      expect.objectContaining({
        name: 'Winter saving',
        kind: 'PERCENT',
        value: 1250,
        validFrom: '2026-12-07T18:30:00.000Z',
        validTo: '2027-01-06T18:29:59.999Z',
        appliesTo: 'ALL',
        mode: 'AUTO',
        active: true,
      }),
    ]);
  });

  it('refuses a missing day without calling the API', async () => {
    render(<OffersScreen initial={page([])} />);
    fireEvent.click(screen.getByTestId('pb-offer-add'));
    fireEvent.change(screen.getByLabelText(new RegExp(`^${copy.form.name}`)), {
      target: { value: 'No dates' },
    });
    fireEvent.change(screen.getByTestId('pb-offer-percent'), { target: { value: '5' } });
    fireEvent.click(screen.getByTestId('pb-offer-save'));
    expect(sendMock).not.toHaveBeenCalled();
    expect(await screen.findByText(copy.form.datesNeeded)).toBeTruthy();
  });

  it('a used offer cannot change its kind, amount or coupon, and says why', async () => {
    const view: OfferView = {
      ...row,
      appliesTo: 'ALL',
      maxUses: null,
      maxPerCustomer: null,
      minBillPaise: null,
      medicineIds: [],
      categories: [],
      uses: 3,
      discountGivenPaise: 4500,
    };
    getMock.mockResolvedValue({ ok: true, data: view });
    render(<OffersScreen initial={page([row])} />);
    fireEvent.click(screen.getByTestId('pb-offer-edit'));
    const form = await screen.findByTestId('pb-offer-form');
    expect(form.textContent).toContain('used 3 times');
    expect((screen.getByLabelText(copy.form.kind) as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByTestId('pb-offer-percent') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByTestId('pb-offer-coupon') as HTMLInputElement).disabled).toBe(true);
  });
});
