import { renderBillText, rupees, wrap, type BillTextData } from './pharmacy-bill-text';

const data = (over: Partial<BillTextData> = {}): BillTextData => ({
  legalName: 'Shree Medicals',
  addressLines: ['12 Market Road', 'Mysuru, Karnataka 570001'],
  gstin: '29ABCDE1234F1Z5',
  licences: ['Retail KA-RET-100', 'Wholesale KA-WS-200'],
  phone: '080 1234 5678',
  saleNumber: 'PB/2026-27/00042',
  dateText: '05-12-2026',
  timeText: '14:05',
  customerName: 'Meera Nair',
  doctorName: 'Dr. A. Rao',
  departmentName: null,
  duplicate: false,
  lines: [
    {
      quantity: 5,
      unit: 'LOOSE',
      medicineName: 'Paracetamol 500 mg tablets very long name that wraps around',
      manufacturer: 'Cipla',
      batchNumber: 'LOT123',
      expiryText: '12/27',
      ratePaise: 952,
      gstRateBp: 500,
      lineTotalPaise: 5_000,
    },
    {
      quantity: 3,
      unit: 'LOOSE',
      medicineName: 'Cetirizine',
      manufacturer: null,
      batchNumber: 'B9',
      expiryText: '03/28',
      ratePaise: 2_679,
      gstRateBp: 500,
      lineTotalPaise: 2_813,
    },
  ],
  gstPaise: 2_100,
  discountPaise: 0,
  roundOffPaise: -13,
  totalPaise: 22_800,
  billedByName: 'Rohan Shah',
  footerText: 'Goods once sold will not be taken back without a bill. Thank you.',
  ...over,
});

describe('plain text bill', () => {
  it('formats money in rupees and paise', () => {
    expect(rupees(0)).toBe('0.00');
    expect(rupees(5)).toBe('0.05');
    expect(rupees(12_345)).toBe('123.45');
    expect(rupees(-13)).toBe('-0.13');
  });

  it('wraps words and cuts a word longer than the width', () => {
    expect(wrap('aa bb cc dd', 5)).toEqual(['aa bb', 'cc dd']);
    expect(wrap('abcdefghij', 4)).toEqual(['abcd']);
    expect(wrap('', 10)).toEqual([]);
  });

  it.each([80, 96, 132, 60])(
    'no line is longer than %i characters and the columns line up',
    (width) => {
      const text = renderBillText(data(), width);
      const lines = text.split('\n');
      for (const l of lines) expect(l.length).toBeLessThanOrEqual(width);
      const head = lines.find((l) => l.includes('Particulars'))!;
      const items = lines.filter((l) => /^\s+\d+[sub]\s/.test(l));
      expect(items).toHaveLength(2);
      for (const l of items) expect(l.length).toBe(head.length);
      expect(text).toContain('Bill: PB/2026-27/00042');
      expect(text).toContain('GSTIN: 29ABCDE1234F1Z5');
      expect(text).toContain('Retail KA-RET-100');
      expect(text).toContain('228.00');
      expect(text).toContain('Round off');
      expect(text).toContain('Billed by: Rohan Shah');
      expect(text).toContain('Goods once sold');
    },
  );

  it('shows the department line, marks a duplicate, hides a zero round-off and discount', () => {
    const t = renderBillText(
      data({ departmentName: 'Operation Theatre', duplicate: true, roundOffPaise: 0 }),
      80,
    );
    expect(t).toContain('Paid by patient, given to hospital department Operation Theatre');
    expect(t).toContain('*** DUPLICATE ***');
    expect(t).not.toContain('Round off');
    expect(t).not.toContain('Discount');
    expect(renderBillText(data({ discountPaise: 500 }), 80)).toContain('-5.00');
  });

  it('the line reads like the Sukshema bill: qty 5, rate 9.52 each, GST 5%, amount 50.00', () => {
    const lines = renderBillText(data(), 80).split('\n');
    const row = lines.find((l) => l.includes('Paracetamol'))!;
    expect(row).toMatch(/5u\s/);
    expect(row).toContain('9.52');
    expect(row).toMatch(/\s5\s+50\.00$/);
  });

  it('a long medicine name continues on the next line under Particulars', () => {
    const lines = renderBillText(data(), 80).split('\n');
    const at = lines.findIndex((l) => l.includes('Paracetamol'));
    expect(lines[at + 1]!.trim()).toMatch(/^[a-z]/);
  });
});

describe('plain text bill: the extra lines', () => {
  it('labels the rate "Rate ex.GST" and ends with the thank-you line after the footer', () => {
    const lines = renderBillText(data(), 80).split('\n');
    expect(lines.find((l) => l.includes('Particulars'))).toContain('Rate ex.GST');
    expect(lines[lines.length - 1]!.trim()).toBe('Thank you. Get well soon.');
  });
  it('shows the UHID, one "Paid by" line with every mode, and the balance only above zero', () => {
    const text = renderBillText(
      data({
        patientUhid: '2627/00052',
        payments: [
          { modeName: 'Cash', amountPaise: 27_248, referenceNo: null },
          { modeName: 'UPI', amountPaise: 4_880, referenceNo: 'UPI-1' },
        ],
        balanceDuePaise: 1_000,
      }),
      80,
    );
    expect(text).toContain('UHID: 2627/00052');
    expect(text).toContain('Paid by: Cash 272.48, UPI 48.80 (ref UPI-1)');
    expect(text).toContain('Balance on credit');
    const none = renderBillText(data({ balanceDuePaise: 0 }), 80);
    expect(none).not.toContain('Balance on credit');
    expect(none).not.toContain('Paid by');
  });
  it('keeps up to 12 characters of the manufacturer with "...", as much as the page allows, and drops it on a narrow one', () => {
    const long = data({
      lines: [{ ...data().lines[0]!, manufacturer: 'Hindustan Antibiotics' }],
    });
    expect(renderBillText(long, 110)).toContain('Hindustan...');
    expect(renderBillText(long, 80)).not.toContain('Hindustan');
    expect(renderBillText(long, 80)).toContain('Hindu...');
    expect(renderBillText(long, 60)).not.toContain('Hindu');
  });
});
