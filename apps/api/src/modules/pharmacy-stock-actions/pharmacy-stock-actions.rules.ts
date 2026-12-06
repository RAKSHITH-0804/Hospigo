import { MedicineRuleError } from '../pharmacy-stock/pharmacy-medicines.rules';
import { PHARMACY_ACTIONS_CONFIG as C } from './pharmacy-stock-actions.config';

/** Shape and type checks of the request bodies of the stock actions. The service and the database check the rest. */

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

const idOf = (v: unknown, field: string): string => {
  if (typeof v !== 'string' || !C.idPattern.test(v)) return err(field, 'ID_INVALID');
  return v;
};

function whole(v: unknown, field: string, min: number): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min) {
    return err(field, 'NUMBER_INVALID');
  }
  return v;
}

function text(v: unknown, field: string, max: number, required: boolean): string {
  if (typeof v !== 'string') return err(field, required ? 'REQUIRED' : 'TEXT_INVALID');
  const t = v.trim();
  if (required && t === '') err(field, 'REQUIRED');
  if (t.length > max) err(field, 'TOO_LONG');
  return t;
}

function optionalText(v: unknown, field: string, max: number): string | null {
  if (v === undefined || v === null) return null;
  const t = text(v, field, max, false);
  return t === '' ? null : t;
}

function keyOf(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  return text(v, 'idempotencyKey', 80, true);
}

export function parseWriteOff(body: unknown) {
  const o = objectOf(body, ['batchId', 'quantityUnits', 'reason', 'idempotencyKey']);
  return {
    batchId: idOf(o.batchId, 'batchId'),
    quantityUnits: whole(o.quantityUnits, 'quantityUnits', 1),
    reason: text(o.reason, 'reason', C.reasonMax, true),
    idempotencyKey: keyOf(o.idempotencyKey),
  };
}

export function parseDisposal(body: unknown) {
  const o = objectOf(body, ['batchId', 'quantityUnits', 'reason', 'idempotencyKey']);
  return {
    batchId: idOf(o.batchId, 'batchId'),
    quantityUnits:
      o.quantityUnits === undefined ? null : whole(o.quantityUnits, 'quantityUnits', 1),
    reason: optionalText(o.reason, 'reason', C.reasonMax),
    idempotencyKey: keyOf(o.idempotencyKey),
  };
}

export type ReturnInput = {
  supplierId: string;
  creditNoteNo: string | null;
  note: string | null;
  lines: Array<{ batchId: string; quantityUnits: number; reason: string }>;
  idempotencyKey: string | null;
};

export function parseSupplierReturn(body: unknown): ReturnInput {
  const o = objectOf(body, ['supplierId', 'creditNoteNo', 'note', 'lines', 'idempotencyKey']);
  if (!Array.isArray(o.lines) || o.lines.length === 0) return err('lines', 'NO_LINES');
  if (o.lines.length > C.maxReturnLines) return err('lines', 'TOO_MANY_LINES');
  const lines = o.lines.map((entry, i) => {
    const at = `lines.${i}`;
    const l = objectOf(entry, ['batchId', 'quantityUnits', 'reason'], at);
    return {
      batchId: idOf(l.batchId, `${at}.batchId`),
      quantityUnits: whole(l.quantityUnits, `${at}.quantityUnits`, 1),
      reason: text(l.reason, `${at}.reason`, C.reasonMax, true),
    };
  });
  return {
    supplierId: idOf(o.supplierId, 'supplierId'),
    creditNoteNo: optionalText(o.creditNoteNo, 'creditNoteNo', C.creditNoteMax),
    note: optionalText(o.note, 'note', C.noteMax),
    lines,
    idempotencyKey: keyOf(o.idempotencyKey),
  };
}

const letterOf = (v: unknown, field: string): string | null => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^[A-Za-z]$/.test(v)) return err(field, 'LETTER_INVALID');
  return v.toUpperCase();
};

export function parseAuditStart(body: unknown) {
  const o = objectOf(body ?? {}, [
    'note',
    'medicineIds',
    'q',
    'category',
    'letterFrom',
    'letterTo',
  ]);
  let medicineIds: string[] | null = null;
  if (o.medicineIds !== undefined && o.medicineIds !== null) {
    if (!Array.isArray(o.medicineIds) || o.medicineIds.length === 0) {
      return err('medicineIds', 'NO_MEDICINES');
    }
    if (o.medicineIds.length > C.maxAuditMedicines) return err('medicineIds', 'TOO_MANY');
    medicineIds = [...new Set(o.medicineIds.map((id, i) => idOf(id, `medicineIds.${i}`)))];
  }
  const letterFrom = letterOf(o.letterFrom, 'letterFrom');
  const letterTo = letterOf(o.letterTo, 'letterTo');
  if (letterTo && !letterFrom) return err('letterFrom', 'REQUIRED');
  return {
    note: optionalText(o.note, 'note', C.noteMax),
    medicineIds,
    q: optionalText(o.q, 'q', C.selectionTextMax),
    category: optionalText(o.category, 'category', C.selectionTextMax),
    letterFrom,
    letterTo,
  };
}

export function parseCounts(body: unknown) {
  const o = objectOf(body, ['lines']);
  if (!Array.isArray(o.lines) || o.lines.length === 0) return err('lines', 'NO_LINES');
  if (o.lines.length > C.maxCountLines) return err('lines', 'TOO_MANY_LINES');
  const lines = o.lines.map((entry, i) => {
    const at = `lines.${i}`;
    const l = objectOf(entry, ['lineId', 'countedUnits'], at);
    return {
      lineId: idOf(l.lineId, `${at}.lineId`),
      countedUnits: whole(l.countedUnits, `${at}.countedUnits`, 0),
    };
  });
  if (new Set(lines.map((l) => l.lineId)).size !== lines.length)
    return err('lines', 'DUPLICATE_LINE');
  return { lines };
}
