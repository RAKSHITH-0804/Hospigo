/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { staffCopy } from '@/config/staff-copy';
import type { DueRow, DuesOf } from '@/lib/pharmacy/credit-types';
import { CustomersScreen } from './customers-screen';
import { DuesScreen } from './dues-screen';

const getMock = jest.fn();
const sendMock = jest.fn();
jest.mock('@/lib/pharmacy/billing-api', () => ({
  billingGet: (...a: unknown[]) => getMock(...a),
  billingSend: (...a: unknown[]) => sendMock(...a),
  billingUrl: (p: string) => `/api/staff/pharmacy/billing/${p}`,
  newAttemptKey: (p: string) => `${p}-key`,
}));

const copy = staffCopy.pharmacy.billing.credit;
const due: DueRow = {
  customerId: 'c1',
  name: 'Suresh Patil',
  phone: null,
  customerType: 'STAFF',
  duePaise: 15000,
  bills: 2,
  oldest: '2026-11-01T05:00:00.000Z',
  within30Paise: 10000,
  from31To60Paise: 5000,
  over60Paise: 0,
};
const duesOf: DuesOf = {
  customer: {
    id: 'c1',
    name: 'Suresh Patil',
    phone: null,
    customerType: 'STAFF',
    creditAllowed: true,
    creditLimitPaise: null,
    active: true,
    patientId: null,
    staffUserId: 'u1',
    ipdRef: null,
    effectiveCreditLimitPaise: null,
    outstandingPaise: 15000,
  },
  bills: [
    {
      id: 's1',
      saleNumber: 'PB/1',
      createdAt: '2026-11-01T05:00:00.000Z',
      totalPaise: 5000,
      duePaise: 5000,
    },
    {
      id: 's2',
      saleNumber: 'PB/2',
      createdAt: '2026-12-01T05:00:00.000Z',
      totalPaise: 10000,
      duePaise: 10000,
    },
  ],
  receipts: [],
};
const modes = [
  { id: 'cash', code: 'CASH', name: 'Cash', requiresReference: false },
  { id: 'upi', code: 'UPI', name: 'UPI', requiresReference: true },
];

beforeEach(() => {
  getMock.mockReset();
  sendMock.mockReset();
  getMock.mockImplementation((path: string) =>
    Promise.resolve(
      path === 'counter/payment-modes'
        ? { ok: true, data: { items: modes } }
        : path === 'dues'
          ? { ok: true, data: { page: 1, pageSize: 25, total: 1, items: [due] } }
          : { ok: true, data: duesOf },
    ),
  );
});

async function openSettle() {
  render(
    <DuesScreen initial={{ page: 1, pageSize: 25, total: 1, items: [due] }} canSettle canExport />,
  );
  fireEvent.click(screen.getByTestId('pb-due-open'));
  fireEvent.click(await screen.findByTestId('pb-take-payment'));
  await screen.findByTestId('pb-settle-CASH');
}

describe('DuesScreen', () => {
  it('lists who owes, with ageing and the Excel link only for people who may export', () => {
    const { unmount } = render(
      <DuesScreen
        initial={{ page: 1, pageSize: 25, total: 1, items: [due] }}
        canSettle
        canExport
      />,
    );
    expect(screen.getByText('Suresh Patil')).toBeTruthy();
    expect(document.body.textContent).toContain('150.00');
    expect(screen.getByTestId('pb-dues-export').getAttribute('href')).toContain('dues/export');
    unmount();
    render(
      <DuesScreen
        initial={{ page: 1, pageSize: 25, total: 1, items: [due] }}
        canSettle={false}
        canExport={false}
      />,
    );
    expect(screen.queryByTestId('pb-dues-export')).toBeNull();
  });

  it('previews that a payment fills the oldest bill first', async () => {
    await openSettle();
    fireEvent.change(screen.getByTestId('pb-settle-CASH'), { target: { value: '70' } });
    const preview = screen.getByTestId('pb-settle-preview').textContent!;
    expect(preview).toContain('PB/1: ₹50.00');
    expect(preview).toContain('PB/2: ₹20.00');
    expect(preview.indexOf('PB/1')).toBeLessThan(preview.indexOf('PB/2'));
  });

  it('refuses more than is owed and does not call the API', async () => {
    await openSettle();
    fireEvent.change(screen.getByTestId('pb-settle-CASH'), { target: { value: '200' } });
    fireEvent.click(screen.getByTestId('pb-settle-confirm'));
    expect(sendMock).not.toHaveBeenCalled();
    expect(screen.getAllByText(copy.dues.settle.more).length).toBeGreaterThan(0);
  });

  it('sends the payments with one idempotency key and shows the receipt link', async () => {
    sendMock.mockResolvedValue({
      ok: true,
      data: {
        id: 'r1',
        receiptNumber: 'PR/2026-27/00001',
        totalPaise: 15000,
        customer: duesOf.customer,
        payments: [],
      },
    });
    await openSettle();
    fireEvent.change(screen.getByTestId('pb-settle-CASH'), { target: { value: '150' } });
    fireEvent.click(screen.getByTestId('pb-settle-confirm'));
    await waitFor(() => expect(sendMock).toHaveBeenCalled());
    expect(sendMock.mock.calls[0]).toEqual([
      'POST',
      'dues/settle',
      {
        customerId: 'c1',
        payments: [{ paymentModeId: 'cash', amountPaise: 15000, referenceNo: null }],
        idempotencyKey: 'due-key',
      },
    ]);
    expect((await screen.findByTestId('pb-receipt-link')).getAttribute('href')).toContain(
      'receipts/r1/print',
    );
  });
});

describe('CustomersScreen', () => {
  const row = {
    id: 'c1',
    name: 'Suresh Patil',
    phone: null,
    customerType: 'STAFF' as const,
    creditAllowed: true,
    creditLimitPaise: 50000,
    active: true,
  };
  it('shows credit and the limit, and no Add or Edit without the write right', () => {
    const { unmount } = render(
      <CustomersScreen
        initial={{ page: 1, pageSize: 25, total: 1, items: [row] }}
        canWrite
        canSetCredit
      />,
    );
    expect(document.body.textContent).toContain('500.00');
    expect(screen.getByTestId('pb-customer-add')).toBeTruthy();
    unmount();
    render(
      <CustomersScreen
        initial={{ page: 1, pageSize: 25, total: 1, items: [row] }}
        canWrite={false}
        canSetCredit={false}
      />,
    );
    expect(screen.queryByTestId('pb-customer-add')).toBeNull();
    expect(screen.queryByRole('button', { name: copy.customers.edit })).toBeNull();
  });

  it('sends the credit limit in paise only for a type that may have credit', async () => {
    sendMock.mockResolvedValue({ ok: true, data: { id: 'c2' } });
    getMock.mockResolvedValue({ ok: true, data: { page: 1, pageSize: 25, total: 0, items: [] } });
    render(
      <CustomersScreen
        initial={{ page: 1, pageSize: 25, total: 0, items: [] }}
        canWrite
        canSetCredit
      />,
    );
    fireEvent.click(screen.getByTestId('pb-customer-add'));
    expect(screen.queryByTestId('pb-customer-credit')).toBeNull(); // a walk-in has no credit
    fireEvent.change(screen.getByLabelText(copy.customers.form.type), { target: { value: 'IPD' } });
    fireEvent.change(screen.getByLabelText(new RegExp(`^${copy.customers.form.name}`)), {
      target: { value: 'Mahesh Gowda' },
    });
    fireEvent.change(screen.getByLabelText(copy.customers.form.ipdRef), {
      target: { value: 'ADM-1' },
    });
    fireEvent.click(screen.getByTestId('pb-customer-credit'));
    fireEvent.change(screen.getByTestId('pb-customer-limit'), { target: { value: '150.50' } });
    fireEvent.click(screen.getByTestId('pb-customer-save'));
    await waitFor(() => expect(sendMock).toHaveBeenCalled());
    expect(sendMock.mock.calls[0]![2]).toMatchObject({
      customerType: 'IPD',
      name: 'Mahesh Gowda',
      ipdRef: 'ADM-1',
      creditAllowed: true,
      creditLimitPaise: 15050,
    });
  });
});
