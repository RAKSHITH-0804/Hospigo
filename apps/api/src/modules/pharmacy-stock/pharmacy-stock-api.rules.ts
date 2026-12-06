import { MedicineRuleError } from './pharmacy-medicines.rules';
import { PHARMACY_STOCK_API_CONFIG as C } from './pharmacy-stock-api.config';
import type { EntryUnit } from './engine/stock-money';
import type { ReceiptLineRequest } from './engine/stock-engine.service';
import { parseExpiryInput } from './engine/stock-expiry';
import { StockEngineError } from './engine/stock-errors';
import { isValidPoFormat } from './pharmacy-po-number';
import { STOCK_LIMITS } from './engine/stock-money';

/** Shape and type checks of the stock request bodies. The engine and the database check the rest. */

const err = (field: string, reason: string): never => {
  throw new MedicineRuleError(field, reason);
};

function objectOf(
  body: unknown,
  known: ReadonlyArray<string>,
  field = 'body',
): Record<string, unknown> {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return err(field, 'BODY_INVALID');
  }
  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!known.includes(key)) err(field === 'body' ? key : `${field}.${key}`, 'FIELD_UNKNOWN');
  }
  return record;
}

function whole(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) return err(field, 'NUMBER_INVALID');
  return v;
}

function text(v: unknown, field: string, max: number, required: boolean): string {
  if (typeof v !== 'string') return err(field, required ? 'REQUIRED' : 'TEXT_INVALID');
  const t = v.trim();
  if (required && t === '') err(field, 'REQUIRED');
  if (t.length > max) err(field, 'TOO_LONG');
  return t;
}

const LINE_FIELDS = [
  'medicineId',
  'batchNumber',
  'expiry',
  'enteredUnit',
  'enteredQuantity',
  'freeQuantity',
  'enteredPricePaise',
  'mrpPerPackPaise',
] as const;

export function parseReceiptLines(raw: unknown): ReceiptLineRequest[] {
  if (!Array.isArray(raw) || raw.length === 0) return err('lines', 'NO_LINES');
  if (raw.length > STOCK_LIMITS.maxLines) return err('lines', 'TOO_MANY_LINES');
  return raw.map((entry, i) => {
    const at = `lines.${i}`;
    const o = objectOf(entry, LINE_FIELDS, at);
    const unit = o.enteredUnit;
    if (typeof unit !== 'string' || !(C.entryUnits as readonly string[]).includes(unit)) {
      err(`${at}.enteredUnit`, 'ENTRY_UNIT_INVALID');
    }
    let expiryDate: string;
    try {
      expiryDate = parseExpiryInput(typeof o.expiry === 'string' ? o.expiry : '');
    } catch (error) {
      if (error instanceof StockEngineError) return err(`${at}.expiry`, 'EXPIRY_INVALID');
      throw error;
    }
    return {
      medicineId: text(o.medicineId, `${at}.medicineId`, 64, true),
      batchNumber: text(o.batchNumber, `${at}.batchNumber`, 60, true),
      expiryDate,
      enteredUnit: unit as EntryUnit,
      enteredQuantity: whole(o.enteredQuantity, `${at}.enteredQuantity`),
      freeQuantity: o.freeQuantity === undefined ? 0 : whole(o.freeQuantity, `${at}.freeQuantity`),
      enteredPricePaise: whole(o.enteredPricePaise, `${at}.enteredPricePaise`),
      mrpPerPackPaise: whole(o.mrpPerPackPaise, `${at}.mrpPerPackPaise`),
    };
  });
}

export function parsePreview(body: unknown): { lines: ReceiptLineRequest[] } {
  const o = objectOf(body, ['lines']);
  return { lines: parseReceiptLines(o.lines) };
}

export type ReceiptBody = {
  supplierId: string;
  supplierInvoiceNo: string;
  receivedDate: string;
  note: string | null;
  idempotencyKey: string | null;
  lines: ReceiptLineRequest[];
};

export function parseReceipt(body: unknown): ReceiptBody {
  const o = objectOf(body, [
    'supplierId',
    'supplierInvoiceNo',
    'receivedDate',
    'note',
    'idempotencyKey',
    'lines',
  ]);
  const note =
    o.note === undefined || o.note === null ? null : text(o.note, 'note', C.noteMax, false);
  return {
    supplierId: text(o.supplierId, 'supplierId', 64, true),
    supplierInvoiceNo: text(o.supplierInvoiceNo, 'supplierInvoiceNo', C.invoiceMax, true),
    receivedDate: text(o.receivedDate, 'receivedDate', 10, true),
    note: note === '' ? null : note,
    idempotencyKey:
      o.idempotencyKey === undefined ? null : text(o.idempotencyKey, 'idempotencyKey', 80, true),
    lines: parseReceiptLines(o.lines),
  };
}

export function parseAdjust(body: unknown): {
  delta: number;
  reason: string;
  idempotencyKey: string | null;
} {
  const o = objectOf(body, ['delta', 'reason', 'idempotencyKey']);
  return {
    delta: whole(o.delta, 'delta'),
    reason: text(o.reason, 'reason', C.reasonMax, true),
    idempotencyKey:
      o.idempotencyKey === undefined ? null : text(o.idempotencyKey, 'idempotencyKey', 80, true),
  };
}

export function parseSettings(body: unknown): {
  expiringSoonDays?: number;
  prescriptionValidDays?: number;
  poRequiresApproval?: boolean;
  poNumberFormat?: string;
} {
  const o = objectOf(body, [
    'expiringSoonDays',
    'prescriptionValidDays',
    'poRequiresApproval',
    'poNumberFormat',
  ]);
  const out: {
    expiringSoonDays?: number;
    prescriptionValidDays?: number;
    poRequiresApproval?: boolean;
    poNumberFormat?: string;
  } = {};
  if (o.poRequiresApproval !== undefined) {
    if (typeof o.poRequiresApproval !== 'boolean') err('poRequiresApproval', 'BOOLEAN_INVALID');
    out.poRequiresApproval = o.poRequiresApproval as boolean;
  }
  if (o.poNumberFormat !== undefined) {
    if (!isValidPoFormat(o.poNumberFormat)) err('poNumberFormat', 'FORMAT_INVALID');
    out.poNumberFormat = o.poNumberFormat as string;
  }
  // at least one setting is needed; with none the answer names the first one
  const others =
    o.prescriptionValidDays !== undefined ||
    out.poRequiresApproval !== undefined ||
    out.poNumberFormat !== undefined;
  if (o.expiringSoonDays !== undefined || !others) {
    const days = whole(o.expiringSoonDays, 'expiringSoonDays');
    if (days < C.expiringSoonMinDays || days > C.expiringSoonMaxDays) {
      err('expiringSoonDays', 'DAYS_OUT_OF_RANGE');
    }
    out.expiringSoonDays = days;
  }
  if (o.prescriptionValidDays !== undefined) {
    const days = whole(o.prescriptionValidDays, 'prescriptionValidDays');
    if (days < C.prescriptionValidMinDays || days > C.prescriptionValidMaxDays) {
      err('prescriptionValidDays', 'DAYS_OUT_OF_RANGE');
    }
    out.prescriptionValidDays = days;
  }
  return out;
}
