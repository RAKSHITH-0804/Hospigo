import { MedicineRuleError } from '../pharmacy-stock/pharmacy-medicines.rules';
import {
  parseAuditStart,
  parseCounts,
  parseDisposal,
  parseSupplierReturn,
  parseWriteOff,
} from './pharmacy-stock-actions.rules';

const fails = (fn: () => unknown, field: string, reason: string) => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(MedicineRuleError);
    expect(error).toMatchObject({ field, reason });
    return;
  }
  throw new Error('expected the rule to refuse');
};

describe('pharmacy stock actions: request rules', () => {
  it('a write-off needs a batch, whole units and a written reason; nothing unknown', () => {
    expect(parseWriteOff({ batchId: 'b1', quantityUnits: 3, reason: '  Broken ' })).toMatchObject({
      reason: 'Broken',
      quantityUnits: 3,
    });
    fails(() => parseWriteOff({ batchId: 'b1', quantityUnits: 3 }), 'reason', 'REQUIRED');
    fails(
      () => parseWriteOff({ batchId: 'b1', quantityUnits: 3, reason: ' ' }),
      'reason',
      'REQUIRED',
    );
    fails(
      () => parseWriteOff({ batchId: 'b1', quantityUnits: 0, reason: 'x' }),
      'quantityUnits',
      'NUMBER_INVALID',
    );
    fails(
      () => parseWriteOff({ batchId: 'b1', quantityUnits: 1, reason: 'x'.repeat(301) }),
      'reason',
      'TOO_LONG',
    );
    fails(
      () => parseWriteOff({ batchId: 'a b', quantityUnits: 1, reason: 'x' }),
      'batchId',
      'ID_INVALID',
    );
    fails(
      () => parseWriteOff({ batchId: 'b1', quantityUnits: 1, reason: 'x', tenantId: 'z' }),
      'tenantId',
      'FIELD_UNKNOWN',
    );
    fails(() => parseWriteOff(null), 'body', 'BODY_INVALID');
  });

  it('a disposal may leave out the quantity and the reason', () => {
    expect(parseDisposal({ batchId: 'b1' })).toMatchObject({ quantityUnits: null, reason: null });
    fails(
      () => parseDisposal({ batchId: 'b1', quantityUnits: -1 }),
      'quantityUnits',
      'NUMBER_INVALID',
    );
  });

  it('a supplier return needs lines, each with a batch, units and a reason', () => {
    const line = { batchId: 'b1', quantityUnits: 2, reason: 'Recall' };
    expect(parseSupplierReturn({ supplierId: 's1', lines: [line] }).lines).toHaveLength(1);
    fails(() => parseSupplierReturn({ supplierId: 's1', lines: [] }), 'lines', 'NO_LINES');
    fails(
      () => parseSupplierReturn({ supplierId: 's1', lines: [{ ...line, reason: '' }] }),
      'lines.0.reason',
      'REQUIRED',
    );
    fails(
      () => parseSupplierReturn({ supplierId: 's1', lines: Array(51).fill(line) }),
      'lines',
      'TOO_MANY_LINES',
    );
    fails(
      () => parseSupplierReturn({ supplierId: 's1', lines: [{ ...line, extra: 1 }] }),
      'lines.0.extra',
      'FIELD_UNKNOWN',
    );
  });

  it('an audit start may be empty; a medicine list must be a non-empty list of ids', () => {
    expect(parseAuditStart(undefined)).toEqual({
      note: null,
      medicineIds: null,
      q: null,
      category: null,
      letterFrom: null,
      letterTo: null,
    });
    expect(
      parseAuditStart({ q: ' para ', category: 'Tablet', letterFrom: 'c', letterTo: 'f' }),
    ).toMatchObject({
      q: 'para',
      category: 'Tablet',
      letterFrom: 'C',
      letterTo: 'F',
    });
    fails(() => parseAuditStart({ letterFrom: '12' }), 'letterFrom', 'LETTER_INVALID');
    fails(() => parseAuditStart({ letterTo: 'C' }), 'letterFrom', 'REQUIRED');
    expect(parseAuditStart({ medicineIds: ['a', 'a', 'b'] }).medicineIds).toEqual(['a', 'b']);
    fails(() => parseAuditStart({ medicineIds: [] }), 'medicineIds', 'NO_MEDICINES');
  });

  it('counts are whole numbers from zero, once per line', () => {
    expect(parseCounts({ lines: [{ lineId: 'l1', countedUnits: 0 }] }).lines).toHaveLength(1);
    fails(
      () => parseCounts({ lines: [{ lineId: 'l1', countedUnits: -1 }] }),
      'lines.0.countedUnits',
      'NUMBER_INVALID',
    );
    fails(
      () =>
        parseCounts({
          lines: [
            { lineId: 'l1', countedUnits: 1 },
            { lineId: 'l1', countedUnits: 2 },
          ],
        }),
      'lines',
      'DUPLICATE_LINE',
    );
    fails(() => parseCounts({ lines: [] }), 'lines', 'NO_LINES');
  });
});
