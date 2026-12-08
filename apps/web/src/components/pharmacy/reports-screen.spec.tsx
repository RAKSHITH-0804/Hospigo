/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { staffCopy } from '@/config/staff-copy';
import { ReportsScreen } from './reports-screen';

const getMock = jest.fn();
jest.mock('@/lib/pharmacy/billing-api', () => ({
  billingGet: (...a: unknown[]) => getMock(...a),
  billingUrl: (p: string, q?: Record<string, string>) =>
    `/api/staff/pharmacy/billing/${p}${q ? `?from=${q.from}&to=${q.to}` : ''}`,
}));

const copy = staffCopy.pharmacy.billing.reports;
const day = (d: string, net: number) => ({
  day: d,
  bills: 2,
  mrpPaise: net,
  discountPaise: 0,
  taxablePaise: Math.round(net / 1.05),
  gstPaise: net - Math.round(net / 1.05),
  roundOffPaise: 0,
  totalPaise: net,
  returns: 0,
  returnedPaise: 0,
  netPaise: net,
});

beforeEach(() => {
  getMock.mockReset();
  getMock.mockResolvedValue({
    ok: true,
    data: {
      page: 1,
      pageSize: 25,
      total: 2,
      items: [day('2026-12-08', 20000), day('2026-12-07', 10000)],
      totals: { totalPaise: 30000, netPaise: 30000, bills: 4 },
    },
  });
});

describe('ReportsScreen', () => {
  it('shows daily sales in the Indian date order with a totals row and a bar per day', async () => {
    render(<ReportsScreen canRegister />);
    expect(await screen.findByText('08/12/2026')).toBeTruthy();
    expect(screen.getByTestId('pb-report-totals').textContent).toContain('₹300.00');
    expect(screen.getByTestId('pb-chart').querySelectorAll('.pb-bar')).toHaveLength(2);
    expect(getMock.mock.calls[0]![0]).toBe('reports/daily-sales');
    expect(getMock.mock.calls[0]![1]).toMatchObject({ page: 1 });
  });

  it('lists the register only for a person with its right', () => {
    const { unmount } = render(<ReportsScreen canRegister={false} />);
    expect(screen.queryByRole('option', { name: copy.names.register })).toBeNull();
    unmount();
    render(<ReportsScreen canRegister />);
    expect(screen.getByRole('option', { name: copy.names.register })).toBeTruthy();
  });

  it('asks the API for the chosen report and its days, and shows the API refusal in words', async () => {
    render(<ReportsScreen canRegister />);
    await screen.findByText('08/12/2026');
    getMock.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'PHARMACY_INVALID',
      reason: 'RANGE_TOO_LARGE',
      field: 'to',
    });
    fireEvent.change(screen.getByTestId('pb-report-from'), { target: { value: '2020-01-01' } });
    expect(
      await screen.findByText(staffCopy.pharmacy.billing.errors.reasons.RANGE_TOO_LARGE as string),
    ).toBeTruthy();
    getMock.mockResolvedValue({ ok: true, data: { items: [], totals: {} } });
    fireEvent.change(screen.getByTestId('pb-report-select'), {
      target: { value: 'payment-modes' },
    });
    await waitFor(() => expect(getMock.mock.calls.at(-1)![0]).toBe('reports/payment-modes'));
    expect(await screen.findByTestId('pb-report-empty')).toBeTruthy();
  });

  it('the stock value report has no day range', async () => {
    render(<ReportsScreen canRegister />);
    fireEvent.change(screen.getByTestId('pb-report-select'), { target: { value: 'stock-value' } });
    await waitFor(() => expect(getMock.mock.calls.at(-1)![0]).toBe('reports/stock-value'));
    expect(screen.queryByTestId('pb-report-from')).toBeNull();
  });
});
