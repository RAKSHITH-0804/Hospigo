/**
 * @jest-environment node
 */
import { staffCopy } from '@/config/staff-copy';
import type { InvestigationPrintData } from '@/lib/radiology/types';
import { investigationBillItems } from './documents';
import type { PrintTemplate } from './types';

const data = (over: Partial<InvestigationPrintData> = {}): InvestigationPrintData => ({
  duplicate: false,
  hasScans: true,
  refundBlocked: false,
  scans: [],
  doctorName: 'Dr. Vinayak Hegde',
  branchName: 'Hubballi Main',
  visitDate: '2026-12-16',
  patient: {
    id: 'p1',
    uhid: 'UH001',
    name: 'Meena Rao',
    gender: 'F',
    ageYears: 41,
    age: { years: 41, months: 2, days: 3 },
    dobIsEstimated: false,
  },
  bill: {
    id: 'b1',
    billNumber: '26-27/00012',
    billType: 'INVESTIGATION',
    billDate: '2026-12-16',
    subtotalPaise: 70000,
    taxPaise: 0,
    totalPaise: 70000,
    paidPaise: 70000,
    refundedPaise: 0,
    paymentStatus: 'PAID',
    billedBy: 'Anitha Gowda',
    lines: [
      {
        lineNo: 1,
        kind: 'INVESTIGATION',
        code: 'INVA',
        description: 'Blood sugar fasting',
        quantity: 1,
        unitPricePaise: 30000,
        taxPaise: 0,
        lineTotalPaise: 30000,
        pricingNote: null,
      },
      {
        lineNo: 2,
        kind: 'INVESTIGATION',
        code: 'XR-CHEST',
        description: 'X-ray chest PA view',
        quantity: 1,
        unitPricePaise: 40000,
        taxPaise: 0,
        lineTotalPaise: 40000,
        pricingNote: null,
      },
    ],
    receipts: [
      { receiptNumber: 'R-26-27/00008', totalPaise: 70000, issuedAt: '2026-12-16T05:00:00.000Z' },
    ],
    payments: [
      {
        id: 'pay1',
        receiptNumber: 'R-26-27/00008',
        amountPaise: 70000,
        paymentMode: { code: 'CASH', name: 'Cash' },
        referenceNo: null,
        paidAt: '2026-12-16T05:00:00.000Z',
      },
    ],
  },
  ...over,
});

const byKey = (items: ReturnType<typeof investigationBillItems>, key: string) =>
  items.find((i) => i.key === key)!;

describe('the printed bill values (lab tests and scans)', () => {
  it('carries the patient, age and sex, UHID, doctor, lines with their rates, total, payment mode and who billed', () => {
    const items = investigationBillItems(data(), 'Nandavana Multispeciality Hospital');
    expect(byKey(items, 'hospitalName')).toMatchObject({
      text: 'Nandavana Multispeciality Hospital',
    });
    expect(byKey(items, 'patientName')).toMatchObject({ text: 'Meena Rao' });
    expect(byKey(items, 'uhid')).toMatchObject({ text: 'UH001' });
    expect(byKey(items, 'age')).toMatchObject({ text: expect.stringContaining('41') });
    expect(byKey(items, 'gender')).toMatchObject({ text: expect.any(String) });
    expect(byKey(items, 'doctorName')).toMatchObject({ text: 'Dr. Vinayak Hegde' });
    expect(byKey(items, 'billNumber')).toMatchObject({ text: '26-27/00012' });
    expect(byKey(items, 'receiptNumber')).toMatchObject({ text: 'R-26-27/00008' });
    expect(byKey(items, 'total')).toMatchObject({ text: '₹700.00' });
    expect(byKey(items, 'billedBy')).toMatchObject({ text: 'Anitha Gowda' });
    expect(byKey(items, 'paymentModes')).toMatchObject({ pairs: [['Cash', '₹700.00']] });
    const lines = byKey(items, 'lines') as { pairs: Array<[string, string]> };
    expect(
      lines.pairs.some(([name, amount]) => name.includes('X-ray chest') && amount === '₹400.00'),
    ).toBe(true);
  });

  it('a bill with a scan ends with the no-refund note, on both line lists', () => {
    const items = investigationBillItems(data(), 'H');
    for (const key of ['lines', 'linesNumbered']) {
      const pairs = (byKey(items, key) as { pairs: Array<[string, string]> }).pairs;
      expect(pairs[pairs.length - 1]).toEqual([staffCopy.investigations.print.noRefundNote, '']);
    }
  });

  it('a design with a Paid value shows the note under it, not as an extra item row', () => {
    // an extra row overflowed the items box and printed over "Total"
    const template = {
      layout: {
        elements: [{ content: { paragraphs: [{ runs: [{ t: 'field', field: 'paid' }] }] } }],
      },
    } as unknown as PrintTemplate;
    const items = investigationBillItems(data(), 'H', template);
    for (const key of ['lines', 'linesNumbered']) {
      expect((byKey(items, key) as { pairs: unknown[] }).pairs).toHaveLength(2);
    }
    expect((byKey(items, 'paid') as { text: string }).text.split('\n')[1]).toBe(
      staffCopy.investigations.print.noRefundNote,
    );
    const labOnly = investigationBillItems(data({ hasScans: false }), 'H', template);
    expect((byKey(labOnly, 'paid') as { text: string }).text).not.toContain('\n');
  });

  it('a refunded bill carries the note under Payment, so it cannot print over "Refunded"', () => {
    const run = (field: string) => ({
      content: { paragraphs: [{ runs: [{ t: 'field', field }] }] },
    });
    const template = {
      layout: { elements: ['paid', 'refunded', 'paymentModes'].map(run) },
    } as unknown as PrintTemplate;
    const base = data();
    const items = investigationBillItems(
      data({ bill: { ...base.bill, refundedPaise: 10000 } }),
      'H',
      template,
    );
    const modes = byKey(items, 'paymentModes') as { pairs: Array<[string, string]> };
    expect(modes.pairs[modes.pairs.length - 1]).toEqual([
      staffCopy.investigations.print.noRefundNote,
      '',
    ]);
    expect((byKey(items, 'paid') as { text: string }).text).not.toContain('\n');
  });

  it('a lab-only bill has no refund note', () => {
    const items = investigationBillItems(data({ hasScans: false }), 'H');
    const pairs = (byKey(items, 'lines') as { pairs: Array<[string, string]> }).pairs;
    expect(pairs.some(([name]) => name === staffCopy.investigations.print.noRefundNote)).toBe(
      false,
    );
    expect(pairs).toHaveLength(2);
  });

  it('a later print says DUPLICATE next to the bill number; the first print does not', () => {
    expect(
      byKey(investigationBillItems(data({ duplicate: true }), 'H'), 'billNumber'),
    ).toMatchObject({
      text: `26-27/00012 · ${staffCopy.investigations.print.duplicate}`,
    });
    expect(
      (byKey(investigationBillItems(data(), 'H'), 'billNumber') as { text: string }).text,
    ).not.toContain(staffCopy.investigations.print.duplicate);
  });
});
