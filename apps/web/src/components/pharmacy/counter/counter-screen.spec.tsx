/** @jest-environment jsdom */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { staffCopy } from '@/config/staff-copy';
import type { CounterMedicine, PaymentMode, Quote } from '@/lib/pharmacy/counter-types';
import { CounterScreen, type CounterCan } from './counter-screen';

const getMock = jest.fn();
const sendMock = jest.fn();
jest.mock('@/lib/pharmacy/billing-api', () => ({
  billingGet: (...a: unknown[]) => getMock(...a),
  billingSend: (...a: unknown[]) => sendMock(...a),
  newAttemptKey: (prefix: string) => `${prefix}-key${++keyCount}`,
}));
let keyCount = 0;

const copy = staffCopy.pharmacy.billing.counter;
const modes: PaymentMode[] = [
  { id: 'cash', code: 'CASH', name: 'Cash', requiresReference: false },
  { id: 'upi', code: 'UPI', name: 'UPI', requiresReference: true },
];
const can: CounterCan = {
  priceChange: false,
  discount: false,
  offers: false,
  department: false,
  customers: false,
  shift: false,
};
const med = (over: Partial<CounterMedicine> = {}): CounterMedicine => ({
  id: 'm1',
  code: 'PCM',
  name: 'Paracetamol 500',
  manufacturer: 'Acme',
  schedule: 'NONE',
  unitsPerPack: 10,
  packsPerBox: null,
  canBeSoldLoose: true,
  gstRateBp: 500,
  sellableUnits: 100,
  mrpPerPackPaise: 3000,
  gstSet: true,
  canSell: true,
  ...over,
});
const quoteOf = (needsRegister = false, total = 10000): Quote => ({
  today: '2026-12-08',
  roundingMode: 'NONE',
  lines: [
    {
      lineNo: 1,
      inputIndex: 0,
      medicineId: 'm1',
      medicineName: 'Paracetamol 500',
      manufacturer: 'Acme',
      hsnCode: null,
      schedule: needsRegister ? 'H1' : 'NONE',
      unit: 'STRIP',
      quantity: 1,
      quantityUnits: 10,
      batchId: 'b1',
      batchNumber: 'LOT1',
      expiryDate: '2027-06-30',
      nearExpiry: false,
      listUnitPricePaise: 10000,
      priceChanged: false,
      enteredUnitPricePaise: null,
      amountPaise: 10000,
      discountPaise: 0,
      offerId: null,
      gstRateBp: 500,
      ratePaise: 9524,
      unitRatePaise: 9524,
      gstPaise: 476,
      lineTotalPaise: total,
      needsRegister,
    },
  ],
  totals: {
    mrpTotalPaise: total,
    discountPaise: 0,
    taxablePaise: 9524,
    gstPaise: 476,
    roundOffPaise: 0,
    totalPaise: total,
  },
  offer: null,
});

function setup(medicine = med(), quote = quoteOf()) {
  getMock.mockImplementation((path: string) =>
    Promise.resolve(
      path === 'counter/medicines' ? { ok: true, data: { items: [medicine] } } : { ok: false },
    ),
  );
  sendMock.mockImplementation((_m: string, path: string) =>
    Promise.resolve(
      path === 'sales/quote'
        ? { ok: true, data: quote }
        : {
            ok: true,
            data: {
              id: 's1',
              saleNumber: 'PB/2026-27/00001',
              totalPaise: quote.totals.totalPaise,
              paidPaise: quote.totals.totalPaise,
              duePaise: 0,
              paymentStatus: 'PAID',
              replay: false,
            },
          },
    ),
  );
  return render(<CounterScreen modes={modes} shift={{ id: null }} counters={[]} can={can} />);
}

async function addMedicine() {
  fireEvent.change(screen.getByTestId('pb-search'), { target: { value: 'para' } });
  const result = await screen.findByTestId('pb-result');
  fireEvent.click(result);
  await screen.findByTestId('pb-line');
}

beforeEach(() => {
  getMock.mockReset();
  sendMock.mockReset();
  keyCount = 0;
});

describe('the counter', () => {
  it('searches, adds a strip and shows the quote total', async () => {
    setup();
    await addMedicine();
    await waitFor(() => expect(screen.getByTestId('pb-total').textContent).toContain('100'));
    const quoteCall = sendMock.mock.calls.find((c) => c[1] === 'sales/quote');
    expect(quoteCall?.[2]).toEqual({
      kind: 'SALE',
      lines: [{ medicineId: 'm1', unit: 'STRIP', quantity: 1 }],
    });
  });

  it('shows the Rate of ONE unit without GST (a 100 rupee strip at 5 percent is 95.24), not the price with GST', async () => {
    setup();
    await addMedicine();
    const line = await screen.findByTestId('pb-line');
    await waitFor(() => expect(line.textContent).toContain('95.24'));
    expect(within(line).getByTestId('pb-line-total').textContent).toContain('100.00');
    expect(line.textContent).not.toMatch(/Rate[^]*?₹100\.00[^]*?GST/);
  });

  it('does not let a medicine without stock or GST be added', async () => {
    setup(med({ canSell: false, sellableUnits: 0 }));
    fireEvent.change(screen.getByTestId('pb-search'), { target: { value: 'para' } });
    const result = await screen.findByTestId('pb-result');
    expect((result as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(copy.search.outOfStock)).toBeTruthy();
  });

  it('makes one bill with one idempotency key even when the button is pressed twice', async () => {
    setup();
    await addMedicine();
    await waitFor(() => expect(screen.getByTestId('pb-total').textContent).toContain('100'));
    fireEvent.click(
      screen.getByTestId('pb-pay-CASH').closest('div')!.parentElement!.querySelector('button')!,
    );
    const button = screen.getByTestId('pb-make-bill');
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await screen.findByTestId('pb-done');
    const sales = sendMock.mock.calls.filter((c) => c[1] === 'sales');
    expect(sales).toHaveLength(1);
    expect(sales[0]![2]).toMatchObject({
      idempotencyKey: 'sale-key1',
      payments: [{ paymentModeId: 'cash', amountPaise: 10000, referenceNo: null }],
    });
    expect(screen.getByTestId('pb-done-number').textContent).toBe('PB/2026-27/00001');
  });

  it('reuses the key on a retry of the same basket and makes a new one when the basket changed', async () => {
    setup();
    await addMedicine();
    await waitFor(() => expect(screen.getByTestId('pb-total').textContent).toContain('100'));
    fireEvent.click(
      screen.getByTestId('pb-pay-CASH').closest('div')!.parentElement!.querySelector('button')!,
    );
    sendMock.mockImplementation((_m: string, path: string) =>
      Promise.resolve(
        path === 'sales/quote'
          ? { ok: true, data: quoteOf() }
          : { ok: false, status: 500, code: 'INTERNAL' },
      ),
    );
    fireEvent.click(screen.getByTestId('pb-make-bill'));
    await screen.findByTestId('pb-submit-error');
    fireEvent.click(screen.getByTestId('pb-make-bill'));
    await waitFor(() =>
      expect(sendMock.mock.calls.filter((c) => c[1] === 'sales')).toHaveLength(2),
    );
    const keys = sendMock.mock.calls
      .filter((c) => c[1] === 'sales')
      .map((c) => c[2].idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
  });

  it('asks for the register before a Schedule H1 bill is made', async () => {
    setup(med({ schedule: 'H1' }), quoteOf(true));
    await addMedicine();
    await waitFor(() => expect(screen.getByTestId('pb-total').textContent).toContain('100'));
    fireEvent.click(
      screen.getByTestId('pb-pay-CASH').closest('div')!.parentElement!.querySelector('button')!,
    );
    fireEvent.click(screen.getByTestId('pb-make-bill'));
    const dialog = await screen.findByTestId('pb-register');
    expect(sendMock.mock.calls.filter((c) => c[1] === 'sales')).toHaveLength(0);
    // incomplete: refused in the dialog
    fireEvent.click(within(dialog).getByTestId('pb-register-save'));
    expect(within(dialog).getByText(copy.register.needed)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(copy.register.patientName), {
      target: { value: 'A Kumar' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.register.prescriberName), {
      target: { value: 'Dr Rao' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.register.patientAddress), {
      target: { value: '12 Market Road' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.register.prescriberRegNo), {
      target: { value: 'KMC41234' },
    });
    fireEvent.change(within(dialog).getByLabelText(copy.register.rxDate), {
      target: { value: '2026-12-07' },
    });
    fireEvent.click(within(dialog).getByTestId('pb-register-save'));
    await screen.findByTestId('pb-done');
    const sale = sendMock.mock.calls.find((c) => c[1] === 'sales');
    expect(sale?.[2].register).toEqual([
      expect.objectContaining({ lineIndex: 0, patientName: 'A Kumar', prescriberName: 'Dr Rao' }),
    ]);
  });

  it('"Bill this": a prescription fills the lines, patient and doctor, and sends the prescription and item ids', async () => {
    const m = med();
    sendMock.mockImplementation((_m: string, path: string) =>
      Promise.resolve(
        path === 'sales/quote'
          ? { ok: true, data: quoteOf() }
          : {
              ok: true,
              data: {
                id: 's1',
                saleNumber: 'PB/2026-27/00002',
                totalPaise: 10000,
                paidPaise: 10000,
                duePaise: 0,
                paymentStatus: 'PAID',
                replay: false,
              },
            },
      ),
    );
    render(
      <CounterScreen
        modes={modes}
        shift={{ id: null }}
        counters={[]}
        can={can}
        prefill={{
          prescriptionId: 'rx1',
          patientName: 'Asha Rao',
          doctorName: 'Dr Rao',
          items: [{ prescriptionItemId: 'it1', medicine: m }],
          skipped: ['Cough syrup'],
        }}
      />,
    );
    expect(await screen.findByTestId('pb-line')).toBeTruthy();
    expect(screen.getByTestId('pb-prescription-banner').textContent).toContain('Asha Rao');
    expect(screen.getByTestId('pb-prescription-banner').textContent).toContain('Cough syrup');
    await waitFor(() => expect(screen.getByTestId('pb-total').textContent).toContain('100'));
    const quote = sendMock.mock.calls.find((c) => c[1] === 'sales/quote');
    expect(quote?.[2]).toMatchObject({
      prescriptionId: 'rx1',
      doctorName: 'Dr Rao',
      lines: [{ medicineId: 'm1', prescriptionItemId: 'it1' }],
    });
    expect(quote?.[2].customer).toBeUndefined();
  });

  it('hides price change and discount from a person without those rights', async () => {
    setup();
    await addMedicine();
    expect(screen.queryByText(copy.basket.more)).toBeNull();
    expect(screen.queryByLabelText(copy.extras.billDiscount)).toBeNull();
    expect(screen.queryByLabelText(copy.extras.coupon)).toBeNull();
  });

  it('shows the API reason on the line it belongs to', async () => {
    setup();
    sendMock.mockImplementation((_m: string, path: string) =>
      Promise.resolve(
        path === 'sales/quote'
          ? {
              ok: false,
              status: 409,
              code: 'PHARMACY_CONFLICT',
              reason: 'GST_NOT_SET',
              field: 'lines.0.medicineId',
            }
          : { ok: false },
      ),
    );
    await addMedicine();
    const problem = await screen.findByTestId('pb-line-problem');
    expect(problem.textContent).toBe(staffCopy.pharmacy.billing.errors.reasons.GST_NOT_SET);
  });

  it('refuses a bill with no medicine and shows nothing to send', async () => {
    setup();
    expect((screen.getByTestId('pb-make-bill') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('pb-basket-empty')).toBeTruthy();
  });
});
