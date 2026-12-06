import { MedicineRuleError } from '../pharmacy-stock/pharmacy-medicines.rules';
import type { EntryUnit } from '../pharmacy-stock/engine/stock-money';
import { PHARMACY_TRANSFERS_CONFIG as C } from './pharmacy-transfers.config';

/** Shape and type checks of the transfer request bodies. The engine and the database check the rest. */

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

export type TransferLineInput = {
  medicineId: string;
  enteredUnit: EntryUnit;
  enteredQuantity: number;
};
export type TransferInput = {
  toBranchId: string;
  note: string | null;
  lines: TransferLineInput[];
  idempotencyKey: string | null;
};

export function parseTransfer(body: unknown): TransferInput {
  const o = objectOf(body, ['toBranchId', 'note', 'lines', 'idempotencyKey']);
  const toBranchId = idOf(o.toBranchId, 'toBranchId');
  let note: string | null = null;
  if (o.note !== undefined && o.note !== null) {
    if (typeof o.note !== 'string') return err('note', 'TEXT_INVALID');
    note = o.note.trim() === '' ? null : o.note.trim();
    if (note && note.length > C.noteMax) return err('note', 'TOO_LONG');
  }
  if (!Array.isArray(o.lines) || o.lines.length === 0) return err('lines', 'NO_LINES');
  if (o.lines.length > C.maxLines) return err('lines', 'TOO_MANY_LINES');
  const lines = o.lines.map((entry, i) => {
    const at = `lines.${i}`;
    const l = objectOf(entry, ['medicineId', 'enteredUnit', 'enteredQuantity'], at);
    const unit = l.enteredUnit;
    if (typeof unit !== 'string' || !(C.entryUnits as readonly string[]).includes(unit)) {
      return err(`${at}.enteredUnit`, 'UNIT_INVALID');
    }
    return {
      medicineId: idOf(l.medicineId, `${at}.medicineId`),
      enteredUnit: unit as EntryUnit,
      enteredQuantity: whole(l.enteredQuantity, `${at}.enteredQuantity`, 1),
    };
  });
  let key: string | null = null;
  if (o.idempotencyKey !== undefined && o.idempotencyKey !== null) {
    if (typeof o.idempotencyKey !== 'string') return err('idempotencyKey', 'KEY_INVALID');
    key = o.idempotencyKey;
  }
  return { toBranchId, note, lines, idempotencyKey: key };
}

export type ReceiveInput = { lines: Array<{ lineId: string; quantityReceived: number }> };

export function parseReceive(body: unknown): ReceiveInput {
  const o = objectOf(body, ['lines']);
  if (!Array.isArray(o.lines) || o.lines.length === 0) return err('lines', 'NO_LINES');
  if (o.lines.length > C.maxReceiveLines) return err('lines', 'TOO_MANY_LINES');
  return {
    lines: o.lines.map((entry, i) => {
      const at = `lines.${i}`;
      const l = objectOf(entry, ['lineId', 'quantityReceived'], at);
      return {
        lineId: idOf(l.lineId, `${at}.lineId`),
        quantityReceived: whole(l.quantityReceived, `${at}.quantityReceived`, 0),
      };
    }),
  };
}
