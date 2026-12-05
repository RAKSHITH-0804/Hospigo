import { parseRupeesToPaise } from '@/config/money';
import { entryUnitsFor, type StockStructure } from './stock-format';
import type { EntryUnit, ReceiptLineInput } from './stock-types';

/** The medicine a line is about, as the picker keeps it (all from the medicines API). */
export type PickedMedicine = StockStructure & {
  id: string;
  code: string;
  name: string;
  active: boolean;
};

/** One line of the receive form, as typed: text boxes stay text until the line is sent. */
export type LineDraft = {
  key: string;
  medicine: PickedMedicine | null;
  batchNumber: string;
  expiry: string;
  enteredUnit: EntryUnit;
  quantity: string;
  free: string;
  price: string;
  mrp: string;
};

let counter = 0;

export function newLine(): LineDraft {
  counter += 1;
  return {
    key: `line-${counter}`,
    medicine: null,
    batchNumber: '',
    expiry: '',
    enteredUnit: 'PACK',
    quantity: '',
    free: '',
    price: '',
    mrp: '',
  };
}

const WHOLE = /^\d{1,7}$/;

/** A whole number from a box; blank means `blank` (free quantity: 0), else null (not valid). */
export function wholeNumber(text: string, blank: number | null): number | null {
  const t = text.trim();
  if (t === '') return blank;
  return WHOLE.test(t) ? Number(t) : null;
}

/** Picking a medicine keeps the entry level only if the medicine offers it. */
export function withMedicine(line: LineDraft, medicine: PickedMedicine | null): LineDraft {
  const allowed = medicine ? entryUnitsFor(medicine) : (['PACK', 'UNIT'] as EntryUnit[]);
  return {
    ...line,
    medicine,
    enteredUnit: allowed.includes(line.enteredUnit) ? line.enteredUnit : 'PACK',
  };
}

export type LineCheck =
  | { ok: true; input: ReceiptLineInput }
  | { ok: false; reason: 'empty' | 'incomplete' | 'money' | 'numbers' };

/**
 * Turns a typed line into the API shape, or says why it cannot be sent yet. A line with nothing typed
 * is `empty` (ignored); the API repeats every check, this only avoids pointless requests.
 */
export function checkLine(line: LineDraft): LineCheck {
  const untouched =
    !line.medicine &&
    !line.batchNumber.trim() &&
    !line.expiry.trim() &&
    !line.quantity.trim() &&
    !line.free.trim() &&
    !line.price.trim() &&
    !line.mrp.trim();
  if (untouched) return { ok: false, reason: 'empty' };
  if (!line.medicine || !line.batchNumber.trim() || !line.expiry.trim()) {
    return { ok: false, reason: 'incomplete' };
  }
  const quantity = wholeNumber(line.quantity, null);
  const free = wholeNumber(line.free, 0);
  if (quantity === null || quantity < 1 || free === null) {
    return { ok: false, reason: 'numbers' };
  }
  const price = parseRupeesToPaise(line.price);
  const mrp = parseRupeesToPaise(line.mrp);
  if (price === null || mrp === null || mrp < 1) {
    return { ok: false, reason: 'money' };
  }
  return {
    ok: true,
    input: {
      medicineId: line.medicine.id,
      batchNumber: line.batchNumber.trim(),
      expiry: line.expiry.trim(),
      enteredUnit: line.enteredUnit,
      enteredQuantity: quantity,
      freeQuantity: free,
      enteredPricePaise: price,
      mrpPerPackPaise: mrp,
    },
  };
}

export type DraftCheck =
  | { ok: true; lines: ReceiptLineInput[] }
  | { ok: false; reason: 'none' | 'incomplete' | 'money' | 'numbers'; lineNo?: number };

/** All lines at once: empty lines are dropped, the first bad line is named (1-based item number). */
export function checkLines(lines: readonly LineDraft[]): DraftCheck {
  const out: ReceiptLineInput[] = [];
  for (const [index, line] of lines.entries()) {
    const result = checkLine(line);
    if (result.ok) {
      out.push(result.input);
    } else if (result.reason !== 'empty') {
      return { ok: false, reason: result.reason, lineNo: index + 1 };
    }
  }
  return out.length === 0 ? { ok: false, reason: 'none' } : { ok: true, lines: out };
}

/** The item numbers (1-based) the API counts, mapped from sent lines back to the form's rows. */
export function sentLineRows(lines: readonly LineDraft[]): number[] {
  return lines.flatMap((line, index) => (checkLine(line).ok ? [index] : []));
}
