import { paiseOfInput, unitsOfLevel, type UnitLevel } from '@/lib/pharmacy/billing-format';
import type {
  BasketLine,
  CounterMedicine,
  PaymentEntry,
  RegisterEntry,
} from '@/lib/pharmacy/counter-types';

/** Pure basket logic of the counter: what a new line starts as, how lines merge, and the bodies sent to the API. */

/** The units a medicine can be sold in (a box only when it has a box size; loose only when allowed or a single-unit pack). */
export function unitChoices(m: CounterMedicine): UnitLevel[] {
  const out: UnitLevel[] = [];
  if (m.canBeSoldLoose || m.unitsPerPack === 1) out.push('LOOSE');
  if (m.unitsPerPack > 1) out.push('STRIP');
  if (unitsOfLevel('BOX', m.unitsPerPack, m.packsPerBox) !== null) out.push('BOX');
  return out.length > 0 ? out : ['STRIP'];
}

/** A strip when the medicine has strips, else single units. */
export function defaultUnit(m: CounterMedicine): UnitLevel {
  const choices = unitChoices(m);
  return choices.includes('STRIP') ? 'STRIP' : (choices[0] ?? 'LOOSE');
}

let counter = 0;
export const newLineKey = (): string => `l${Date.now().toString(36)}${(counter++).toString(36)}`;

export function newLine(m: CounterMedicine, quantity = 1, unit?: UnitLevel): BasketLine {
  return {
    key: newLineKey(),
    medicine: m,
    unit: unit ?? defaultUnit(m),
    quantity: String(quantity),
    priceText: '',
    priceReason: '',
    discountText: '',
    discountReason: '',
  };
}

/** Adds a medicine: the same medicine in the same unit (no edits on it) just gets one more. */
export function addToBasket(lines: BasketLine[], m: CounterMedicine): BasketLine[] {
  const unit = defaultUnit(m);
  const i = lines.findIndex(
    (l) =>
      l.medicine.id === m.id &&
      l.unit === unit &&
      l.priceText === '' &&
      l.discountText === '' &&
      !l.prescriptionItemId &&
      !l.batchId,
  );
  if (i < 0) return [...lines, newLine(m)];
  const next = [...lines];
  const q = Number(next[i]!.quantity);
  next[i] = { ...next[i]!, quantity: String(Number.isInteger(q) && q > 0 ? q + 1 : 1) };
  return next;
}

/**
 * What a prescription line becomes at the counter: the units it asks for as loose units when the medicine can be sold
 * loose (or is a single-unit pack), else as whole strips (rounded up). When the prescription did not say, one of the
 * default unit, flagged so the screen can ask the pharmacist to check it.
 */
export function prescribedLine(
  m: CounterMedicine,
  units: number | null,
): { unit: UnitLevel; quantity: number; quantityKnown: boolean } {
  if (units === null || units < 1)
    return { unit: defaultUnit(m), quantity: 1, quantityKnown: false };
  if (m.canBeSoldLoose || m.unitsPerPack === 1) {
    return { unit: 'LOOSE', quantity: units, quantityKnown: true };
  }
  return { unit: 'STRIP', quantity: Math.ceil(units / m.unitsPerPack), quantityKnown: true };
}

/** A whole number of at least 1, else null (the line is then left out of the quote until it is fixed). */
export function quantityOf(text: string): number | null {
  return /^\d{1,6}$/.test(text.trim()) && Number(text) >= 1 ? Number(text) : null;
}

/** Lines that can be priced now (a valid quantity). */
export const quotable = (lines: BasketLine[]): BasketLine[] =>
  lines.filter((l) => quantityOf(l.quantity) !== null);

export type SaleOptions = {
  customer: { id?: string; name?: string; phone?: string } | null;
  doctorName: string;
  couponCode: string;
  billDiscountText: string;
  billDiscountReason: string;
  department: { on: boolean; name: string };
  prescriptionId: string | null;
};

export function lineBody(l: BasketLine) {
  const qty = quantityOf(l.quantity) ?? 1;
  const price = l.priceText.trim() === '' ? null : paiseOfInput(l.priceText);
  const discount = l.discountText.trim() === '' ? null : paiseOfInput(l.discountText);
  return {
    medicineId: l.medicine.id,
    unit: l.unit,
    quantity: qty,
    ...(price !== null ? { unitPricePaise: price } : {}),
    ...(price !== null && l.priceReason.trim() !== ''
      ? { priceChangeReason: l.priceReason.trim() }
      : {}),
    ...(l.prescriptionItemId ? { prescriptionItemId: l.prescriptionItemId } : {}),
    ...(l.batchId ? { batchId: l.batchId } : {}),
    ...(discount !== null && discount > 0
      ? { discountPaise: discount, discountReason: l.discountReason.trim() }
      : {}),
  };
}

/** The common part of a quote and a sale. Empty text boxes are left out so the API sees only what was entered. */
export function saleBody(lines: BasketLine[], o: SaleOptions) {
  const billDiscount = o.billDiscountText.trim() === '' ? null : paiseOfInput(o.billDiscountText);
  const customer = o.customer && Object.keys(o.customer).length > 0 ? o.customer : null;
  return {
    kind: o.department.on ? ('DEPARTMENT_SUPPLY' as const) : ('SALE' as const),
    ...(o.department.on ? { departmentName: o.department.name.trim() } : {}),
    ...(customer ? { customer } : {}),
    ...(o.prescriptionId ? { prescriptionId: o.prescriptionId } : {}),
    ...(o.doctorName.trim() !== '' ? { doctorName: o.doctorName.trim() } : {}),
    ...(o.couponCode.trim() !== '' ? { couponCode: o.couponCode.trim() } : {}),
    ...(billDiscount !== null && billDiscount > 0
      ? { billDiscount: { amountPaise: billDiscount, reason: o.billDiscountReason.trim() } }
      : {}),
    lines: lines.map(lineBody),
  };
}

export function paymentsBody(entries: PaymentEntry[]) {
  return entries
    .map((e) => ({ e, paise: e.amountText.trim() === '' ? 0 : (paiseOfInput(e.amountText) ?? -1) }))
    .filter(({ paise }) => paise !== 0)
    .map(({ e, paise }) => ({
      paymentModeId: e.paymentModeId,
      amountPaise: paise,
      referenceNo: e.referenceNo.trim() === '' ? null : e.referenceNo.trim(),
    }));
}

/** Total of the amounts typed; null when one of them is not a valid money amount. */
export function paidOf(entries: PaymentEntry[]): number | null {
  let sum = 0;
  for (const e of entries) {
    if (e.amountText.trim() === '') continue;
    const p = paiseOfInput(e.amountText);
    if (p === null) return null;
    sum += p;
  }
  return sum;
}

export const emptyRegister = (name = '', doctor = ''): RegisterEntry => ({
  patientName: name,
  patientAge: '',
  patientAddress: '',
  patientPhone: '',
  prescriberName: doctor,
  prescriberRegNo: '',
  rxDate: '',
});

export function registerBody(lineIndex: number, r: RegisterEntry) {
  const age = r.patientAge.trim() === '' ? null : Number(r.patientAge);
  return {
    lineIndex,
    patientName: r.patientName.trim(),
    patientAge: age !== null && Number.isInteger(age) ? age : null,
    patientAddress: r.patientAddress.trim(),
    patientPhone: r.patientPhone.trim() === '' ? null : r.patientPhone.trim(),
    prescriberName: r.prescriberName.trim(),
    prescriberRegNo: r.prescriberRegNo.trim(),
    ...(r.rxDate.trim() !== '' ? { rxDate: r.rxDate.trim() } : {}),
  };
}

/**
 * True when the register entry has what a Schedule H1 / X sale cannot go without: the patient, the address, the doctor,
 * the doctor's registration number and the prescription date. With a prescription of the inbox the API takes the
 * patient, doctor, registration number and date from the prescription, so only the address is needed.
 */
export const registerComplete = (
  r: RegisterEntry | undefined,
  fromPrescription = false,
): boolean => {
  if (!r || r.patientAddress.trim() === '') return false;
  if (fromPrescription) return true;
  return (
    r.patientName.trim() !== '' &&
    r.prescriberName.trim() !== '' &&
    r.prescriberRegNo.trim() !== '' &&
    r.rxDate.trim() !== ''
  );
};
