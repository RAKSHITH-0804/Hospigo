import { isExpired, parseExpiryInput } from '../pharmacy-stock/engine/stock-expiry';
import { normalizeBatchNumber } from '../pharmacy-stock/engine/stock-engine.service';
import type { EntryUnit } from '../pharmacy-stock/engine/stock-money';
import { isoDate } from '../pharmacy-stock/engine/stock-time';
import { OPENING_STOCK_CONFIG, type OpeningColumnKey } from './opening-stock.config';
import type { RawCell } from './xlsx-file';

/** The pure rules of one opening-stock row (no database): what a cell may hold and what it becomes. */

export type OpeningCells = Record<OpeningColumnKey, RawCell>;

export type OpeningRowOk = {
  ok: true;
  code: string;
  batchNumber: string;
  expiryDate: string;
  enteredUnit: EntryUnit;
  enteredQuantity: number;
  enteredPricePaise: number;
  mrpPerPackPaise: number;
};
export type OpeningRowBad = { ok: false; code: string; field: OpeningColumnKey };
export type OpeningRowResult = OpeningRowOk | OpeningRowBad;

const MAX_PAISE = 2_147_483_647;
const bad = (code: string, field: OpeningColumnKey): OpeningRowBad => ({ ok: false, code, field });

const isMarked = (v: RawCell): boolean =>
  typeof v === 'object' && v !== null && !(v instanceof Date);

/** The cell as plain text for the stored copy (what the errors-only file shows back). */
export function rawText(v: RawCell): string {
  if (v === null) return '';
  if (v instanceof Date) return isoDate(v);
  if (typeof v === 'object') return '';
  return String(v).slice(0, OPENING_STOCK_CONFIG.cellTextMax);
}

/** Rupees as typed (a number or text such as "12.50") to paise; at most two decimals; null when it is not that. */
export function rupeesToPaise(v: RawCell): number | null {
  let text: string;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return null;
    text = String(v);
    if (/e/i.test(text)) return null;
  } else if (typeof v === 'string') {
    text = v
      .trim()
      .replace(/^(rs\.?|₹)\s*/i, '')
      .replace(/,/g, '');
  } else return null;
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text);
  if (!m) return null;
  const paise = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
  return paise <= MAX_PAISE ? paise : null;
}

/** An expiry date: a date cell, YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, MM/YYYY or YYYY-MM (month forms mean the last day). */
export function expiryOf(v: RawCell): string | null {
  try {
    if (v instanceof Date) {
      if (Number.isNaN(v.getTime())) return null;
      return parseExpiryInput(isoDate(v));
    }
    if (typeof v !== 'string') return null;
    const text = v.trim();
    const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
    if (dmy) {
      return parseExpiryInput(`${dmy[3]}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}`);
    }
    return parseExpiryInput(text);
  } catch {
    return null;
  }
}

function quantityOf(v: RawCell): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 1 ? v : null;
  if (typeof v === 'string' && /^\d{1,9}$/.test(v.trim())) {
    const n = Number(v.trim());
    return n >= 1 ? n : null;
  }
  return null;
}

/** One row, cell by cell. `today` is the hospital day (YYYY-MM-DD). Only the first problem is reported. */
export function parseOpeningRow(cells: OpeningCells, today: string): OpeningRowResult {
  for (const key of Object.keys(cells) as OpeningColumnKey[]) {
    if (isMarked(cells[key])) return bad('FORMULA_NOT_ALLOWED', key);
  }
  const code = typeof cells.code === 'string' ? cells.code.trim() : String(cells.code ?? '').trim();
  if (code === '') return bad('CODE_REQUIRED', 'code');

  let batchNumber: string;
  try {
    batchNumber = normalizeBatchNumber(rawText(cells.batch));
  } catch {
    return bad('BATCH_NUMBER_INVALID', 'batch');
  }

  const expiryDate = expiryOf(cells.expiry);
  if (!expiryDate) return bad('EXPIRY_INVALID', 'expiry');
  if (isExpired(expiryDate, today)) return bad('EXPIRED', 'expiry');

  const enteredQuantity = quantityOf(cells.quantity);
  if (enteredQuantity === null) return bad('QUANTITY_INVALID', 'quantity');

  const unitText = rawText(cells.unit).trim().toUpperCase();
  const enteredUnit = unitText === '' ? 'PACK' : unitText;
  if (enteredUnit !== 'BOX' && enteredUnit !== 'PACK' && enteredUnit !== 'UNIT') {
    return bad('UNIT_INVALID', 'unit');
  }

  const enteredPricePaise = rupeesToPaise(cells.cost);
  if (enteredPricePaise === null) return bad('COST_INVALID', 'cost');
  const mrpPerPackPaise = rupeesToPaise(cells.mrp);
  if (mrpPerPackPaise === null || mrpPerPackPaise < 1) return bad('MRP_INVALID', 'mrp');

  return {
    ok: true,
    code,
    batchNumber,
    expiryDate,
    enteredUnit,
    enteredQuantity,
    enteredPricePaise,
    mrpPerPackPaise,
  };
}
