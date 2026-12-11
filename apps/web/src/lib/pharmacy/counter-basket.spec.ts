import {
  addToBasket,
  defaultUnit,
  newLine,
  paidOf,
  paymentsBody,
  prescribedLine,
  quantityOf,
  quotable,
  registerBody,
  registerComplete,
  saleBody,
  unitChoices,
  type SaleOptions,
} from './counter-basket';
import type { CounterMedicine } from './counter-types';

const med = (over: Partial<CounterMedicine> = {}): CounterMedicine => ({
  id: 'm1',
  code: 'PCM',
  name: 'Paracetamol',
  manufacturer: null,
  schedule: 'NONE',
  unitsPerPack: 10,
  packsPerBox: 10,
  canBeSoldLoose: true,
  gstRateBp: 500,
  sellableUnits: 500,
  mrpPerPackPaise: 3000,
  gstSet: true,
  canSell: true,
  ...over,
});
const options = (over: Partial<SaleOptions> = {}): SaleOptions => ({
  customer: null,
  doctorName: '',
  couponCode: '',
  billDiscountText: '',
  billDiscountReason: '',
  department: { on: false, name: '' },
  prescriptionId: null,
  ...over,
});

describe('units', () => {
  it('offers loose, strip and box when all exist', () => {
    expect(unitChoices(med())).toEqual(['LOOSE', 'STRIP', 'BOX']);
    expect(defaultUnit(med())).toBe('STRIP');
  });
  it('offers no loose unit when the medicine cannot be sold loose, and no box without a box size', () => {
    expect(unitChoices(med({ canBeSoldLoose: false, packsPerBox: null }))).toEqual(['STRIP']);
  });
  it('a single-unit pack is sold in single units', () => {
    expect(unitChoices(med({ unitsPerPack: 1, canBeSoldLoose: false, packsPerBox: null }))).toEqual(
      ['LOOSE'],
    );
    expect(defaultUnit(med({ unitsPerPack: 1, packsPerBox: null }))).toBe('LOOSE');
  });
});

describe('the basket', () => {
  it('adding the same medicine in the same unit adds one more', () => {
    const once = addToBasket([], med());
    const twice = addToBasket(once, med());
    expect(twice).toHaveLength(1);
    expect(twice[0]!.quantity).toBe('2');
  });
  it('a line with a changed price is not merged with a plain add', () => {
    const lines = [{ ...newLine(med()), priceText: '25' }];
    expect(addToBasket(lines, med())).toHaveLength(2);
  });
  it('quantity must be a whole number of 1 or more', () => {
    expect(quantityOf('3')).toBe(3);
    expect(quantityOf('0')).toBeNull();
    expect(quantityOf('2.5')).toBeNull();
    expect(quantityOf('')).toBeNull();
    expect(quantityOf('-1')).toBeNull();
  });
  it('a line with a bad quantity is left out of the quote', () => {
    const lines = [newLine(med()), { ...newLine(med({ id: 'm2' })), quantity: 'x' }];
    expect(quotable(lines)).toHaveLength(1);
  });
});

describe('the sale body', () => {
  it('sends only what was entered', () => {
    const body = saleBody([newLine(med(), 2, 'LOOSE')], options());
    expect(body).toEqual({
      kind: 'SALE',
      lines: [{ medicineId: 'm1', unit: 'LOOSE', quantity: 2 }],
    });
  });
  it('sends a price in paise with its reason, and a discount with its reason', () => {
    const l = {
      ...newLine(med()),
      priceText: '24.50',
      priceReason: 'damaged strip',
      discountText: '5',
      discountReason: 'regular customer',
    };
    expect(saleBody([l], options()).lines[0]).toMatchObject({
      unitPricePaise: 2450,
      priceChangeReason: 'damaged strip',
      discountPaise: 500,
      discountReason: 'regular customer',
    });
  });
  it('a department supply carries the department and no walk-in customer', () => {
    const body = saleBody(
      [newLine(med())],
      options({ department: { on: true, name: ' Ward 3 ' } }),
    );
    expect(body.kind).toBe('DEPARTMENT_SUPPLY');
    expect(body).toMatchObject({ departmentName: 'Ward 3' });
  });
  it('a customer, doctor, coupon and bill discount are passed', () => {
    const body = saleBody(
      [newLine(med())],
      options({
        customer: { id: 'c1' },
        doctorName: 'Dr Rao',
        couponCode: 'DIWALI',
        billDiscountText: '10',
        billDiscountReason: 'staff',
      }),
    );
    expect(body).toMatchObject({
      customer: { id: 'c1' },
      doctorName: 'Dr Rao',
      couponCode: 'DIWALI',
      billDiscount: { amountPaise: 1000, reason: 'staff' },
    });
  });
});

describe('payments', () => {
  it('leaves out empty and zero amounts and trims references', () => {
    const body = paymentsBody([
      { paymentModeId: 'cash', amountText: '100', referenceNo: '' },
      { paymentModeId: 'upi', amountText: '50.5', referenceNo: ' T123 ' },
      { paymentModeId: 'card', amountText: '', referenceNo: '' },
    ]);
    expect(body).toEqual([
      { paymentModeId: 'cash', amountPaise: 10000, referenceNo: null },
      { paymentModeId: 'upi', amountPaise: 5050, referenceNo: 'T123' },
    ]);
  });
  it('the paid total is null when an amount is not money', () => {
    expect(paidOf([{ paymentModeId: 'a', amountText: '10', referenceNo: '' }])).toBe(1000);
    expect(paidOf([{ paymentModeId: 'a', amountText: '1o', referenceNo: '' }])).toBeNull();
    expect(paidOf([])).toBe(0);
  });
});

describe('the register', () => {
  const entry = {
    patientName: 'A Kumar',
    patientAge: '34',
    patientAddress: 'Main road',
    patientPhone: '',
    prescriberName: 'Dr Rao',
    prescriberRegNo: 'KMC123',
    rxDate: '2026-12-01',
  };
  it('needs the patient, address, doctor, registration number and date', () => {
    expect(registerComplete(entry)).toBe(true);
    expect(registerComplete({ ...entry, patientName: ' ' })).toBe(false);
    expect(registerComplete({ ...entry, patientAddress: '' })).toBe(false);
    expect(registerComplete({ ...entry, prescriberRegNo: '' })).toBe(false);
    expect(registerComplete({ ...entry, rxDate: '' })).toBe(false);
    expect(registerComplete(undefined)).toBe(false);
  });
  it('with a prescription of the inbox only the address is needed', () => {
    expect(
      registerComplete(
        { ...entry, patientName: '', prescriberName: '', prescriberRegNo: '', rxDate: '' },
        true,
      ),
    ).toBe(true);
    expect(registerComplete({ ...entry, patientAddress: '' }, true)).toBe(false);
  });
  it('is sent with the line index and a numeric age', () => {
    expect(registerBody(2, entry)).toMatchObject({
      lineIndex: 2,
      patientAge: 34,
      patientPhone: null,
      rxDate: '2026-12-01',
    });
  });
});

describe('prescribedLine', () => {
  it('sells the prescribed units loose when the medicine can be sold loose', () => {
    expect(prescribedLine(med(), 15)).toEqual({ unit: 'LOOSE', quantity: 15, quantityKnown: true });
  });
  it('rounds up to whole strips when it cannot be sold loose', () => {
    const strips = med({ canBeSoldLoose: false });
    expect(prescribedLine(strips, 15)).toEqual({ unit: 'STRIP', quantity: 2, quantityKnown: true });
    expect(prescribedLine(strips, 10)).toEqual({ unit: 'STRIP', quantity: 1, quantityKnown: true });
  });
  it('starts at one and says so when the prescription did not give a quantity', () => {
    expect(prescribedLine(med({ canBeSoldLoose: false }), null)).toEqual({
      unit: 'STRIP',
      quantity: 1,
      quantityKnown: false,
    });
  });
  it('a line with a chosen batch is not merged into another of the same medicine', () => {
    const m = med({ canBeSoldLoose: false });
    const first = { ...newLine(m), batchId: 'b1' };
    expect(addToBasket([first], m)).toHaveLength(2);
  });
  it('sends the chosen batch with the line', () => {
    expect(saleBody([{ ...newLine(med()), batchId: 'b9' }], options()).lines[0]).toMatchObject({
      batchId: 'b9',
    });
  });
});
