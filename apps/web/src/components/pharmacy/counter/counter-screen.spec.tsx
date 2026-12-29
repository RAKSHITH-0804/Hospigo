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
  customers: false,
  setGst: false,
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

function setup(medicine = med(), quote = quoteOf(), canMore: Partial<typeof can> = {}) {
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
  return render(<CounterScreen modes={modes} can={{ ...can, ...canMore }} />);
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

  it('does not add a medicine without stock; clicking it says why', async () => {
    setup(med({ canSell: false, sellableUnits: 0, blockedReason: 'OUT_OF_STOCK' }));
    fireEvent.change(screen.getByTestId('pb-search'), { target: { value: 'para' } });
    const result = await screen.findByTestId('pb-result');
    expect(result.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText(copy.search.outOfStock)).toBeTruthy();
    fireEvent.click(result);
    expect(screen.queryByTestId('pb-line')).toBeNull();
    expect(screen.getByTestId('pb-blocked').textContent).toContain('out of stock at this branch');
  });

  it('a medicine without a GST rate says so, and Enter says it too; the link only for people who may set GST', async () => {
    setup(med({ canSell: false, gstSet: false, gstRateBp: null, blockedReason: 'GST_NOT_SET' }));
    fireEvent.change(screen.getByTestId('pb-search'), { target: { value: 'para' } });
    await screen.findByTestId('pb-result');
    fireEvent.keyDown(screen.getByTestId('pb-search'), { key: 'Enter' });
    const note = screen.getByTestId('pb-blocked');
    expect(note.textContent).toContain('its GST rate is not set');
    expect(note.textContent).toContain(copy.search.askAdmin);
    expect(note.querySelector('a')).toBeNull();
  });

  it('a person who may set GST gets a Set GST link to the Medicines list', async () => {
    setup(
      med({ canSell: false, gstSet: false, gstRateBp: null, blockedReason: 'GST_NOT_SET' }),
      quoteOf(),
      { setGst: true },
    );
    fireEvent.change(screen.getByTestId('pb-search'), { target: { value: 'para' } });
    fireEvent.click(await screen.findByTestId('pb-result'));
    const link = screen.getByTestId('pb-blocked').querySelector('a')!;
    expect(link.textContent).toBe(copy.search.setGst);
    expect(link.getAttribute('href')).toBe('/app/pharmacy?tab=medicines#missing-gst');
  });

  it('a line short of entered stock shows the amber notice and the bill continues', async () => {
    const quote = quoteOf();
    quote.lines[0] = {
      ...quote.lines[0]!,
      stockShortUnits: 10,
      stockEnteredUnits: 20,
      quantityUnits: 30,
    };
    setup(med({ canSell: true, sellableUnits: 0, shortfallOk: true }), quote);
    await addMedicine();
    const note = await screen.findByTestId('pb-not-entered');
    expect(note.textContent).toContain('Only 20 tablets are entered in stock');
    expect(note.textContent).toContain('The other 10 tablets go out as stock not yet entered.');
    expect(note.textContent).toContain('The bill continues. Stock will show −10');
    expect(screen.getByTestId('pb-make-bill')).toBeTruthy();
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

  const payCash = () =>
    fireEvent.click(
      screen.getByTestId('pb-pay-CASH').closest('div')!.parentElement!.querySelector('button')!,
    );
  const answers = (sale: Record<string, unknown>) =>
    sendMock.mockImplementation((_m: string, path: string) =>
      Promise.resolve(path === 'sales/quote' ? { ok: true, data: quoteOf() } : sale),
    );
  const salesKeys = () =>
    sendMock.mock.calls.filter((c) => c[1] === 'sales').map((c) => c[2].idempotencyKey);

  it('after a lost answer the basket is locked and Check again asks with the SAME key (no second bill)', async () => {
    setup();
    await addMedicine();
    await waitFor(() => expect(screen.getByTestId('pb-total').textContent).toContain('100'));
    payCash();
    answers({ ok: false, status: 0, code: 'UNAVAILABLE' });
    fireEvent.click(screen.getByTestId('pb-make-bill'));
    expect((await screen.findByTestId('pb-submit-error')).textContent).toContain(
      copy.submit.unsure,
    );
    // locked: nothing can be edited and the basket cannot be cleared
    expect(screen.getByTestId('pb-search').matches(':disabled')).toBe(true);
    expect(screen.getByTestId('pb-qty').matches(':disabled')).toBe(true);
    expect((screen.getByText(copy.submit.reset) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('pb-make-bill').textContent).toBe(copy.submit.checkAgain);
    // the bill had been made after all: the same key gets the same bill back
    answers({
      ok: true,
      data: {
        id: 's1',
        saleNumber: 'PB/2026-27/00001',
        totalPaise: 10000,
        paidPaise: 10000,
        duePaise: 0,
        paymentStatus: 'PAID',
        replay: true,
      },
    });
    fireEvent.click(screen.getByTestId('pb-make-bill'));
    await screen.findByTestId('pb-done');
    expect(screen.getByText(copy.done.replay)).toBeTruthy();
    const keys = salesKeys();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('a server error also counts as unknown; the lock holds through a second lost answer', async () => {
    setup();
    await addMedicine();
    await waitFor(() => expect(screen.getByTestId('pb-total').textContent).toContain('100'));
    payCash();
    answers({ ok: false, status: 502, code: 'UNAVAILABLE' });
    fireEvent.click(screen.getByTestId('pb-make-bill'));
    await screen.findByTestId('pb-submit-error');
    fireEvent.click(screen.getByTestId('pb-make-bill'));
    await waitFor(() => expect(salesKeys()).toHaveLength(2));
    expect(screen.getByTestId('pb-search').matches(':disabled')).toBe(true);
    expect(new Set(salesKeys()).size).toBe(1);
  });

  it('only a confirmed refusal unlocks the basket; an edited basket then gets a new key', async () => {
    setup();
    await addMedicine();
    await waitFor(() => expect(screen.getByTestId('pb-total').textContent).toContain('100'));
    payCash();
    answers({ ok: false, status: 0, code: 'UNAVAILABLE' });
    fireEvent.click(screen.getByTestId('pb-make-bill'));
    await screen.findByTestId('pb-submit-error');
    answers({ ok: false, status: 409, code: 'PHARMACY_CONFLICT', reason: 'INSUFFICIENT_STOCK' });
    fireEvent.click(screen.getByTestId('pb-make-bill'));
    await waitFor(() => expect(screen.getByTestId('pb-search').matches(':disabled')).toBe(false));
    fireEvent.change(screen.getByTestId('pb-qty'), { target: { value: '2' } });
    await waitFor(() => expect(screen.getByTestId('pb-total').textContent).toContain('100'));
    answers({ ok: false, status: 409, code: 'PHARMACY_CONFLICT', reason: 'INSUFFICIENT_STOCK' });
    await waitFor(() => {
      fireEvent.click(screen.getByTestId('pb-make-bill'));
      expect(salesKeys()).toHaveLength(3);
    });
    const keys = salesKeys();
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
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
        can={can}
        prefill={{
          prescriptionId: 'rx1',
          patientName: 'Asha Rao',
          doctorName: 'Dr Rao',
          items: [
            {
              prescriptionItemId: 'it1',
              medicine: m,
              unit: 'STRIP',
              quantity: 1,
              quantityKnown: true,
            },
          ],
          skipped: ['Cough syrup: GST rate not set. Ask your pharmacy admin to set it.'],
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

  it('"New sale" after a prescription bill is a walk-in again: no prescription id is sent', async () => {
    sendMock.mockImplementation((_m: string, path: string) =>
      Promise.resolve(
        path === 'sales/quote'
          ? { ok: true, data: quoteOf() }
          : {
              ok: true,
              data: {
                id: 's1',
                saleNumber: 'PB/2026-27/00003',
                totalPaise: 10000,
                paidPaise: 10000,
                duePaise: 0,
                paymentStatus: 'PAID',
                replay: false,
              },
            },
      ),
    );
    getMock.mockImplementation((path: string) =>
      Promise.resolve(
        path === 'counter/medicines' ? { ok: true, data: { items: [med()] } } : { ok: false },
      ),
    );
    render(
      <CounterScreen
        modes={modes}
        can={can}
        prefill={{
          prescriptionId: 'rx1',
          patientName: 'Asha Rao',
          doctorName: 'Dr Rao',
          items: [
            {
              prescriptionItemId: 'it1',
              medicine: med(),
              unit: 'STRIP',
              quantity: 1,
              quantityKnown: true,
            },
          ],
          skipped: [],
        }}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('pb-total').textContent).toContain('100'));
    fireEvent.click(
      screen.getByTestId('pb-pay-CASH').closest('div')!.parentElement!.querySelector('button')!,
    );
    fireEvent.click(screen.getByTestId('pb-make-bill'));
    fireEvent.click(await screen.findByTestId('pb-new-sale'));
    expect(screen.queryByTestId('pb-prescription-banner')).toBeNull();
    await addMedicine();
    await waitFor(() => {
      const quotes = sendMock.mock.calls.filter((c) => c[1] === 'sales/quote');
      expect(quotes.at(-1)![2].prescriptionId).toBeUndefined();
      expect(quotes.at(-1)![2].lines[0].prescriptionItemId).toBeUndefined();
    });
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

describe('the counter: clearing a sale', () => {
  const clearButton = () => screen.getByRole('button', { name: copy.submit.reset });
  const newSaleButton = () => screen.getByRole('button', { name: copy.shortcuts.newSale });

  it('asks first when the basket has lines: Keep sale keeps it, Clear sale empties it', async () => {
    setup();
    await addMedicine();
    for (const button of [clearButton, newSaleButton]) {
      fireEvent.click(button());
      expect(screen.getByText(copy.submit.confirmClear.body)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: copy.submit.confirmClear.cancel }));
      expect(screen.queryByText(copy.submit.confirmClear.body)).toBeNull();
      expect(screen.getByTestId('pb-line')).toBeTruthy();
    }
    fireEvent.click(newSaleButton());
    fireEvent.click(screen.getByRole('button', { name: copy.submit.confirmClear.confirm }));
    expect(screen.queryByTestId('pb-line')).toBeNull();
  });

  it('does not ask when the basket is empty', () => {
    setup();
    fireEvent.click(newSaleButton());
    expect(screen.queryByText(copy.submit.confirmClear.body)).toBeNull();
    expect(screen.getByTestId('pb-units').textContent).toBe('0');
  });

  it('forgets the cash received of the cleared sale', async () => {
    setup();
    const fillCash = () =>
      fireEvent.click(
        screen.getByRole('button', { name: copy.pay.fillLabel.replace('{mode}', 'Cash') }),
      );
    await addMedicine();
    await waitFor(() => expect(screen.getByTestId('pb-total').textContent).toContain('100'));
    fillCash();
    fireEvent.change(screen.getByLabelText(copy.pay.received), { target: { value: '500' } });
    fireEvent.click(clearButton());
    fireEvent.click(screen.getByRole('button', { name: copy.submit.confirmClear.confirm }));
    await addMedicine();
    await waitFor(() => expect(screen.getByTestId('pb-total').textContent).toContain('100'));
    fillCash();
    expect((screen.getByLabelText(copy.pay.received) as HTMLInputElement).value).toBe('');
  });
});

describe('the counter: prescription quantities and the batch menu', () => {
  it('starts the lines at the prescribed unit and quantity and names the ones the prescription did not give', async () => {
    getMock.mockResolvedValue({ ok: false });
    sendMock.mockImplementation((_m: string, path: string) =>
      Promise.resolve(path === 'sales/quote' ? { ok: true, data: quoteOf() } : { ok: false }),
    );
    render(
      <CounterScreen
        modes={modes}
        can={can}
        prefill={{
          prescriptionId: 'rx1',
          patientName: 'Asha Rao',
          doctorName: 'Dr Rao',
          items: [
            {
              prescriptionItemId: 'it1',
              medicine: med(),
              unit: 'LOOSE',
              quantity: 15,
              quantityKnown: true,
            },
            {
              prescriptionItemId: 'it2',
              medicine: med({ id: 'm2', name: 'Cetirizine 10' }),
              unit: 'STRIP',
              quantity: 1,
              quantityKnown: false,
            },
          ],
          skipped: [],
        }}
      />,
    );
    const lines = await screen.findAllByTestId('pb-line');
    expect((within(lines[0]!).getByTestId('pb-qty') as HTMLInputElement).value).toBe('15');
    expect(
      (within(lines[0]!).getByLabelText(/Unit Paracetamol 500/) as HTMLSelectElement).value,
    ).toBe('LOOSE');
    const banner = screen.getByTestId('pb-prescription-banner').textContent ?? '';
    expect(banner).toContain('Cetirizine 10');
    expect(banner).not.toContain('Paracetamol 500');
    // the pharmacist can still change them
    fireEvent.change(within(lines[0]!).getByTestId('pb-qty'), { target: { value: '20' } });
    await waitFor(() => {
      const q = sendMock.mock.calls.filter((c) => c[1] === 'sales/quote').at(-1)![2];
      expect(q.lines[0]).toMatchObject({ unit: 'LOOSE', quantity: 20 });
    });
  });

  it('lists the batches with expiry and stock, and sends the chosen one', async () => {
    setup();
    await addMedicine();
    getMock.mockImplementation((path: string) =>
      Promise.resolve(
        path === 'counter/medicines/m1/batches'
          ? {
              ok: true,
              data: {
                items: [
                  { id: 'b1', batchNumber: 'LOT1', expiryDate: '2027-06-30', units: 40 },
                  { id: 'b2', batchNumber: 'LOT2', expiryDate: '2028-01-31', units: 100 },
                ],
              },
            }
          : { ok: false },
      ),
    );
    fireEvent.click(screen.getByTestId('pb-batch-toggle'));
    const select = (await screen.findByTestId('pb-batch-select')) as HTMLSelectElement;
    await waitFor(() => expect(select.options.length).toBe(3));
    expect(select.options[0]!.textContent).toBe(copy.basket.batchMenu.automatic);
    expect(select.options[1]!.textContent).toBe('LOT1, expires 30/06/2027, 40 in stock');
    expect(select.options[2]!.textContent).toBe('LOT2, expires 31/01/2028, 100 in stock');
    fireEvent.change(select, { target: { value: 'b2' } });
    await waitFor(() => {
      const q = sendMock.mock.calls.filter((c) => c[1] === 'sales/quote').at(-1)![2];
      expect(q.lines[0].batchId).toBe('b2');
    });
    fireEvent.change(select, { target: { value: '' } });
    await waitFor(() => {
      const q = sendMock.mock.calls.filter((c) => c[1] === 'sales/quote').at(-1)![2];
      expect(q.lines[0].batchId).toBeUndefined();
    });
  });
});
