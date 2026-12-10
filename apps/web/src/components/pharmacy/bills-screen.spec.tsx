/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { staffCopy } from '@/config/staff-copy';
import type { PrintData, SaleRow, SaleView } from '@/lib/pharmacy/bills-types';
import { BillSheet } from './bill-sheet';
import { BillsScreen } from './bills-screen';

const getMock = jest.fn();
jest.mock('@/lib/pharmacy/billing-api', () => ({
  billingGet: (...a: unknown[]) => getMock(...a),
}));

const copy = staffCopy.pharmacy.billing.bills;
const row = (over: Partial<SaleRow> = {}): SaleRow => ({
  id: 's1',
  saleNumber: 'PB/2026-27/00001',
  createdAt: '2026-12-08T04:30:00.000Z',
  customerName: null,
  saleKind: 'SALE',
  totalPaise: 10000,
  paidPaise: 10000,
  paymentStatus: 'PAID',
  lineCount: 1,
  ...over,
});
const page = (items: SaleRow[]) => ({ page: 1, pageSize: 25, total: items.length, items });
const view: SaleView = {
  id: 's1',
  saleNumber: 'PB/2026-27/00001',
  saleKind: 'SALE',
  departmentName: null,
  createdAt: '2026-12-08T04:30:00.000Z',
  billedByName: 'Priya Sharma',
  customerId: null,
  customerName: null,
  customerPhone: null,
  doctorName: null,
  mrpTotalPaise: 10000,
  discountPaise: 0,
  taxablePaise: 9524,
  gstPaise: 476,
  roundOffPaise: 0,
  totalPaise: 10000,
  paidPaise: 10000,
  refundedPaise: 0,
  reversedPaise: 0,
  duePaise: 0,
  paymentStatus: 'PAID',
  lines: [
    {
      lineNo: 1,
      medicineId: 'm1',
      medicineName: 'Paracetamol 500 mg Tablet',
      manufacturer: null,
      hsnCode: null,
      schedule: 'NONE',
      batchId: 'b1',
      batchNumber: 'PCM2612A',
      expiryDate: '2031-12-31',
      unit: 'STRIP',
      quantity: 1,
      quantityUnits: 10,
      returnedUnits: 0,
      priceChanged: false,
      originalUnitPricePaise: null,
      enteredUnitPricePaise: null,
      priceChangeReason: null,
      amountPaise: 10000,
      discountPaise: 0,
      discountReason: null,
      gstRateBp: 500,
      ratePaise: 9524,
      unitRatePaise: 9524,
      gstPaise: 476,
      lineTotalPaise: 10000,
    },
  ],
  payments: [
    {
      id: 'p1',
      modeName: 'Cash',
      amountPaise: 10000,
      referenceNo: null,
      paidAt: '2026-12-08T04:30:00.000Z',
    },
  ],
};

beforeEach(() => getMock.mockReset());

describe('BillsScreen', () => {
  it('lists the bills with the payment word, a walk-in and the Indian date', () => {
    render(<BillsScreen initial={page([row()])} mineOnly={false} canReturn />);
    expect(screen.getByText('PB/2026-27/00001')).toBeTruthy();
    expect(screen.getByText(copy.walkIn)).toBeTruthy();
    expect(
      screen.getAllByText(staffCopy.pharmacy.billing.paymentStatus.PAID as string).length,
    ).toBeGreaterThan(1);
    expect(document.body.textContent).toContain('08/12/2026');
  });

  it('a seller sees "My bills" and asks the mine route; the kind filter is not shown', async () => {
    getMock.mockResolvedValue({ ok: true, data: page([]) });
    render(<BillsScreen initial={null} mineOnly canReturn={false} />);
    expect(screen.getByText(copy.mineTitle)).toBeTruthy();
    expect(screen.queryByLabelText(copy.filters.kind)).toBeNull();
    await waitFor(() => expect(getMock).toHaveBeenCalled());
    expect(getMock.mock.calls[0]![0]).toBe('sales/mine');
  });

  it('filters by payment and asks the list again from page 1', async () => {
    getMock.mockResolvedValue({ ok: true, data: page([]) });
    render(<BillsScreen initial={page([row()])} mineOnly={false} canReturn />);
    fireEvent.click(
      screen.getByRole('button', {
        name: staffCopy.pharmacy.billing.paymentStatus.UNPAID as string,
      }),
    );
    await waitFor(() => expect(getMock).toHaveBeenCalled());
    expect(getMock.mock.calls.at(-1)![0]).toBe('sales');
    expect(getMock.mock.calls.at(-1)![1]).toMatchObject({ status: 'UNPAID', page: 1 });
    expect(await screen.findByText(copy.empty)).toBeTruthy();
  });

  it('opens a bill with its lines, rate per unit, payments and the print links; Return only with the right', async () => {
    getMock.mockResolvedValue({ ok: true, data: view });
    const { unmount } = render(<BillsScreen initial={page([row()])} mineOnly={false} canReturn />);
    fireEvent.click(screen.getByTestId('pb-bill-open'));
    expect(await screen.findByTestId('pb-bill-detail')).toBeTruthy();
    expect(document.body.textContent).toContain('95.24');
    expect(document.body.textContent).toContain('31/12/2031');
    expect(screen.getByTestId('pb-bill-total').textContent).toContain('100.00');
    expect(screen.getByTestId('pb-print-BILL').getAttribute('href')).toContain('layout=BILL');
    expect(screen.getByTestId('pb-return-bill')).toBeTruthy();
    unmount();
    render(<BillsScreen initial={page([row()])} mineOnly={false} canReturn={false} />);
    fireEvent.click(screen.getByTestId('pb-bill-open'));
    await screen.findByTestId('pb-bill-detail');
    expect(screen.queryByTestId('pb-return-bill')).toBeNull();
  });
});

describe('BillSheet', () => {
  const data: PrintData = {
    layout: 'A5',
    duplicate: false,
    header: {
      legalName: 'Lakeview Pharmacy Traders',
      addressLines: ['12 Market Road'],
      phone: null,
      email: null,
      gstin: null,
      licences: ['Retail KA-123'],
    },
    saleNumber: 'PB/2026-27/00001',
    dateText: '08/12/2026',
    timeText: '10:00',
    customerName: 'Asha Rao',
    patientUhid: null,
    payments: [],
    balanceDuePaise: 0,
    doctorName: null,
    departmentName: null,
    billedByName: 'Priya Sharma',
    footerText: 'Goods once sold are not taken back',
    lines: [
      {
        quantity: 5,
        unit: 'LOOSE',
        medicineName: 'Paracetamol',
        manufacturer: null,
        batchNumber: 'PCM2612A',
        expiryText: '12/31',
        ratePaise: 952,
        taxablePaise: 4762,
        gstRateBp: 500,
        gstPaise: 238,
        lineTotalPaise: 5000,
      },
    ],
    gstPaise: 238,
    taxablePaise: 4762,
    discountPaise: 0,
    roundOffPaise: 0,
    totalPaise: 5000,
    charsPerLine: 80,
    text: null,
  };

  it('prints Rate per unit without GST and Amount with GST, under the business name', () => {
    render(<BillSheet data={data} />);
    expect(screen.getByRole('heading', { name: 'Lakeview Pharmacy Traders' })).toBeTruthy();
    const cells = Array.from(document.querySelectorAll('tbody td')).map((c) => c.textContent);
    expect(cells).toContain('₹9.52');
    expect(cells).toContain('₹50.00');
    expect(screen.queryByTestId('pb-bill-duplicate')).toBeNull();
  });

  it('shows DUPLICATE on a second print and the department sentence with the patient paying', () => {
    render(<BillSheet data={{ ...data, duplicate: true, departmentName: 'Operation Theatre' }} />);
    expect(screen.getByTestId('pb-bill-duplicate').textContent).toBe(copy.print.duplicate);
    expect(screen.getByTestId('pb-bill-department').textContent).toBe(
      'Paid by patient, given to hospital department Operation Theatre',
    );
  });

  it('shows the UHID, one Paid by line per mode, the balance only above zero, and the thank-you line', () => {
    const { rerender } = render(
      <BillSheet
        data={{
          ...data,
          patientUhid: '2627/00052',
          payments: [
            { modeName: 'Cash', amountPaise: 27248, referenceNo: null },
            { modeName: 'UPI', amountPaise: 4880, referenceNo: 'UPI-1' },
          ],
          balanceDuePaise: 0,
        }}
        hospitalName="Lakeview Hospital"
        branchName="Main Branch"
      />,
    );
    expect(screen.getByText('2627/00052')).toBeTruthy();
    expect(screen.getByText('Paid by: Cash 272.48')).toBeTruthy();
    expect(screen.getByText('Paid by: UPI 48.80 (ref UPI-1)')).toBeTruthy();
    expect(screen.queryByTestId('pb-bill-balance')).toBeNull();
    expect(screen.getByText('Thank you. Get well soon.')).toBeTruthy();
    expect(screen.getByText(/Lakeview Hospital · Main Branch/)).toBeTruthy();
    rerender(
      <BillSheet
        data={{
          ...data,
          payments: [{ modeName: 'Cash', amountPaise: 1000, referenceNo: null }],
          balanceDuePaise: 4000,
        }}
      />,
    );
    expect(screen.getByTestId('pb-bill-balance').textContent).toContain('40.00');
  });

  it('skips an address line that is empty or the same as the first, and labels the rate without GST', () => {
    render(
      <BillSheet
        data={{
          ...data,
          header: { ...data.header, addressLines: ['12 Market Road', '12 Market Road', ' '] },
        }}
      />,
    );
    expect(screen.getAllByText('12 Market Road')).toHaveLength(1);
    expect(screen.getByRole('columnheader', { name: 'Rate (excl. GST)' })).toBeTruthy();
  });

  it('the plain text layout is the API text in a monospace block as wide as the setting', () => {
    render(
      <BillSheet
        data={{ ...data, layout: 'TEXT', charsPerLine: 40, text: 'LINE ONE\nLINE TWO' }}
      />,
    );
    const pre = screen.getByTestId('pb-bill-text');
    expect(pre.textContent).toBe('LINE ONE\nLINE TWO');
    expect(pre.style.getPropertyValue('--pb-chars')).toBe('40');
  });
});
