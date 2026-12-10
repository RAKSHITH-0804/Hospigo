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
  const daily = {
    ok: true,
    data: {
      page: 1,
      pageSize: 25,
      total: 2,
      items: [day('2026-12-08', 20000), day('2026-12-07', 10000)],
      totals: { totalPaise: 30000, netPaise: 30000, bills: 4 },
    },
  };
  // the first report is the Day collection, which has its own answer
  getMock.mockImplementation(async (path: string) =>
    path === 'reports/day-collection' ? collection([]) : daily,
  );
});

/** The Day collection is the first report; the daily sales are picked from the list. */
async function openDaily() {
  render(<ReportsScreen canRegister />);
  getMock.mockClear();
  fireEvent.change(screen.getByTestId('pb-report-select'), { target: { value: 'daily-sales' } });
  await waitFor(() => expect(getMock.mock.calls.at(-1)![0]).toBe('reports/daily-sales'));
}

const person = (userId: string, name: string, over: Record<string, number> = {}) => ({
  userId,
  name,
  bills: 3,
  cashPaise: 10_000,
  upiPaise: 5_000,
  otherPaise: 0,
  creditPaise: 1_000,
  soldPaise: 16_000,
  returns: 1,
  returnedPaise: 2_000,
  netPaise: 14_000,
  ...over,
});
const collection = (rows: ReturnType<typeof person>[]) => ({
  ok: true,
  data: {
    date: '2026-12-08',
    rows,
    totals: {
      bills: rows.reduce((t, r) => t + r.bills, 0),
      cashPaise: rows.reduce((t, r) => t + r.cashPaise, 0),
      upiPaise: rows.reduce((t, r) => t + r.upiPaise, 0),
      otherPaise: 0,
      creditPaise: rows.reduce((t, r) => t + r.creditPaise, 0),
      soldPaise: rows.reduce((t, r) => t + r.soldPaise, 0),
      returns: rows.reduce((t, r) => t + r.returns, 0),
      returnedPaise: rows.reduce((t, r) => t + r.returnedPaise, 0),
      netPaise: rows.reduce((t, r) => t + r.netPaise, 0),
    },
    later: {
      duesCashPaise: 2_000,
      duesUpiPaise: 4_000,
      duesOtherPaise: 0,
      refundCashPaise: 1_000,
      refundUpiPaise: 0,
      refundOtherPaise: 0,
    },
  },
});
const small = {
  bills: 1,
  cashPaise: 2_000,
  upiPaise: 0,
  creditPaise: 0,
  soldPaise: 2_000,
  returns: 0,
  returnedPaise: 0,
  netPaise: 2_000,
};

describe('ReportsScreen: Day collection', () => {
  const dc = copy.dayCollection;

  it('is the first report, with the purpose line, the four cards and the table with a Total row', async () => {
    getMock.mockResolvedValue(
      collection([person('u1', 'Lakshmi Prabhu'), person('u2', 'Mahesh Shetty', small)]),
    );
    render(<ReportsScreen canRegister branchName="Hubballi Main" />);
    expect(screen.getByText(dc.purpose)).toBeTruthy();
    expect(await screen.findByTestId('pb-dc-cards')).toBeTruthy();
    expect(getMock.mock.calls[0]![0]).toBe('reports/day-collection');
    expect(screen.getByTestId('pb-dc-cash').textContent).toContain('₹120.00');
    expect(screen.getByTestId('pb-dc-upi').textContent).toContain('₹50.00');
    expect(screen.getByTestId('pb-dc-credit').textContent).toContain('₹10.00');
    // net after returns = sold - returns, and the hint says how
    expect(screen.getByTestId('pb-dc-net').textContent).toContain('₹160.00');
    expect(screen.getByTestId('pb-dc-net').textContent).toContain('Sold ₹180.00 − Returns ₹20.00');
    expect(screen.getAllByText('Lakshmi Prabhu').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Mahesh Shetty').length).toBeGreaterThan(0);
    expect(screen.getAllByText(dc.total).length).toBeGreaterThan(0);
    expect((screen.getByTestId('pb-dc-branch') as HTMLInputElement).value).toBe('Hubballi Main');
  });

  it('adds the money that moves the drawer later (dues, refunds) and the cash to count', async () => {
    getMock.mockResolvedValue(collection([person('u1', 'Lakshmi Prabhu')]));
    render(<ReportsScreen canRegister />);
    const note = await screen.findByTestId('pb-dc-later');
    // cash 100.00 + dues in cash 20.00 - refunds in cash 10.00 = 110.00
    expect(note.textContent).toContain('₹110.00');
    expect(note.textContent).toContain('dues paid in cash ₹20.00 and by UPI ₹40.00');
  });

  it('filters by person and date through the API, keeps the person list, and links the Excel file', async () => {
    getMock.mockResolvedValue(
      collection([person('u1', 'Lakshmi Prabhu'), person('u2', 'Mahesh Shetty')]),
    );
    render(<ReportsScreen canRegister />);
    await screen.findByTestId('pb-dc-cards');
    getMock.mockResolvedValue(collection([person('u2', 'Mahesh Shetty')]));
    fireEvent.change(screen.getByTestId('pb-dc-person'), { target: { value: 'u2' } });
    await waitFor(() => expect(getMock.mock.calls.at(-1)![1]).toMatchObject({ userId: 'u2' }));
    // the other person is still in the list after a filtered answer
    expect(screen.getByRole('option', { name: 'Lakshmi Prabhu' })).toBeTruthy();
    fireEvent.change(screen.getByTestId('pb-dc-date'), { target: { value: '2026-12-01' } });
    await waitFor(() =>
      expect(getMock.mock.calls.at(-1)![1]).toMatchObject({ date: '2026-12-01', userId: 'u2' }),
    );
    expect(screen.getByTestId('pb-dc-excel').getAttribute('href')).toContain(
      'reports/day-collection/export',
    );
    expect(screen.getByTestId('pb-dc-excel').textContent).toBe(dc.excel);
  });

  it('says so in words when nobody made a bill or a return on the date', async () => {
    getMock.mockResolvedValue(collection([]));
    render(<ReportsScreen canRegister />);
    expect(await screen.findByTestId('pb-dc-empty')).toBeTruthy();
  });

  it('shows the API refusal in words', async () => {
    getMock.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'PHARMACY_INVALID',
      reason: 'DATE_INVALID',
      field: 'from',
    });
    render(<ReportsScreen canRegister />);
    await waitFor(() => expect(getMock).toHaveBeenCalled());
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});

describe('ReportsScreen', () => {
  it('shows daily sales in the Indian date order with a totals row and a bar per day', async () => {
    await openDaily();
    expect(await screen.findByText('08/12/2026')).toBeTruthy();
    expect(screen.getByTestId('pb-report-totals').textContent).toContain('₹300.00');
    expect(screen.getByTestId('pb-chart').querySelectorAll('.pb-bar')).toHaveLength(2);
    expect(getMock.mock.calls.at(-1)![1]).toMatchObject({ page: 1 });
  });

  it('lists the register only for a person with its right', () => {
    const { unmount } = render(<ReportsScreen canRegister={false} />);
    expect(screen.queryByRole('option', { name: copy.names.register })).toBeNull();
    unmount();
    render(<ReportsScreen canRegister />);
    expect(screen.getByRole('option', { name: copy.names.register })).toBeTruthy();
  });

  it('asks the API for the chosen report and its days, and shows the API refusal in words', async () => {
    await openDaily();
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

  it('the stock value report says how many medicines are negative and that they are not in the value', async () => {
    getMock.mockResolvedValue({
      ok: true,
      data: {
        total: 1,
        page: 1,
        pageSize: 25,
        negative: { medicines: 3, units: 12 },
        totals: { costPaise: 1000, mrpPaise: 1500, expiredCostPaise: 0 },
        items: [
          {
            medicineId: 'm1',
            name: 'Dolo 650',
            units: 5,
            costPaise: 1000,
            mrpPaise: 1500,
            expiredCostPaise: 0,
          },
        ],
      },
    });
    render(<ReportsScreen canRegister />);
    fireEvent.change(screen.getByTestId('pb-report-select'), { target: { value: 'stock-value' } });
    const note = await screen.findByTestId('pb-report-negative');
    expect(note.textContent).toContain('3 medicines have negative stock');
    expect(note.textContent).toContain('not part of this value');
  });
});
