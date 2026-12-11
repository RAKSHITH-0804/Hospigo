import 'reflect-metadata';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

/** Pharmacy Part 11: the bill print data (A4, A5, plain text) over HTTP (hospigo_test). */
describe('Pharmacy bill print (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  let saleId: string;
  let adminsSaleId: string;
  let number: string;
  const print = (token: string, id: string, layout?: string) =>
    k
      .http()
      .get(`/pharmacy/sales/${id}/print-data`)
      .set(k.as(token))
      .query(layout ? { layout } : {});

  beforeAll(async () => {
    k = await bootBillingKit('P11');
    const profile = await k.profile(k.t.admin, {
      phone: '080 1234 5678',
      addressLine2: 'Near Clock Tower',
      city: 'Mysuru',
      state: 'Karnataka',
      pincode: '570001',
      footerText: 'Get well soon. No returns after 7 days.',
    });
    await k
      .http()
      .post(`/pharmacy/profile/${profile.body.id}/licences`)
      .set(k.as(k.t.admin))
      .send({ label: 'Retail', number: 'KA-RET-100' });
    await k
      .http()
      .post(`/pharmacy/profile/${profile.body.id}/licences`)
      .set(k.as(k.t.admin))
      .send({ label: 'Old', number: 'KA-OLD-1', active: false });
    const supplier = await k.supplier();
    const m = await k.medicine({ name: 'Print Tablet 500', manufacturer: 'Cipla' });
    await k.receive(m.id, supplier, { enteredQuantity: 10, expiry: '12/2031' });
    const sale = async (token: string, key: string) =>
      (
        await k
          .http()
          .post('/pharmacy/sales')
          .set(k.as(token))
          .set('Idempotency-Key', key)
          .send({
            customer: { name: 'Meera Nair' },
            doctorName: 'Dr. A. Rao',
            lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 2 }],
            payments: [{ paymentModeId: k.modes.cash, amountPaise: 20_000 }],
          })
      ).body;
    const mine = await sale(k.t.pharmacist, `print-${k.stamp}-mine-key`);
    saleId = mine.id;
    number = mine.saleNumber;
    adminsSaleId = (await sale(k.t.admin, `print-${k.stamp}-admin-key`)).id;
  });
  afterAll(async () => k.close());

  it('gives the header, licences (active only), GSTIN, bill number, date and time, lines and totals', async () => {
    const r = await print(k.t.pharmacist, saleId, 'A4');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      layout: 'BILL',
      duplicate: false,
      saleNumber: number,
      customerName: 'Meera Nair',
      doctorName: 'Dr. A. Rao',
      footerText: 'Get well soon. No returns after 7 days.',
      totalPaise: 20_000,
      text: null,
    });
    expect(r.body.header).toMatchObject({
      legalName: 'Shree Medicals',
      gstin: '29ABCDE1234F1Z5',
      licences: ['Retail KA-RET-100'],
      addressLines: ['12 Market Road', 'Near Clock Tower', 'Mysuru, Karnataka, 570001'],
    });
    expect(r.body.dateText).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    expect(r.body.timeText).toMatch(/^\d{2}:\d{2}$/);
    expect(r.body.lines[0]).toMatchObject({
      quantity: 2,
      unit: 'STRIP',
      medicineName: 'Print Tablet 500',
      manufacturer: 'Cipla',
      expiryText: '12/31',
      gstRateBp: 1200,
      lineTotalPaise: 20_000,
    });
    expect(r.body.gstPaise + r.body.taxablePaise + r.body.roundOffPaise).toBe(20_000);
    expect(r.body.billedByName).toBeTruthy();
  });

  it('a second print says DUPLICATE; the plain text layout carries the whole bill in the set width', async () => {
    await k
      .http()
      .put('/pharmacy/billing-settings')
      .set(k.as(k.t.admin))
      .send({ textCharsPerLine: 96, printPaperDefault: 'TEXT' });
    const r = await print(k.t.pharmacist, saleId);
    expect(r.body).toMatchObject({ layout: 'TEXT', duplicate: true, charsPerLine: 96 });
    const text = r.body.text as string;
    for (const line of text.split('\n')) expect(line.length).toBeLessThanOrEqual(96);
    for (const part of [
      'Shree Medicals',
      'GSTIN: 29ABCDE1234F1Z5',
      'Retail KA-RET-100',
      `Bill: ${number}`,
      'Patient: Meera Nair',
      'Doctor: Dr. A. Rao',
      '*** DUPLICATE ***',
      'Print Tablet 500',
      'Cipla',
      '200.00',
      'Get well soon.',
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain('KA-OLD-1');
    const audits = await k.owner.auditLog.count({
      where: { tenantId: k.A.tenant, action: 'PHARMACY_BILL_PRINT', entityId: saleId },
    });
    expect(audits).toBe(2);
    await k
      .http()
      .put('/pharmacy/billing-settings')
      .set(k.as(k.t.admin))
      .send({ printPaperDefault: 'A5' });
    // an old A5 setting prints as the bill (211 x 147 mm)
    expect((await print(k.t.pharmacist, saleId)).body.layout).toBe('BILL');
  });

  it('refuses a bad layout; a pharmacist prints only their own bills; an admin any; others see nothing', async () => {
    expect((await print(k.t.pharmacist, saleId, 'A3')).status).toBe(400);
    expect((await print(k.t.pharmacist, adminsSaleId)).status).toBe(404);
    expect((await print(k.t.admin, saleId, 'A4')).status).toBe(200);
    expect((await print(k.t.receptionist, saleId)).status).toBe(403);
    expect((await print(k.t.nobody, saleId)).status).toBe(403);
    expect((await k.http().get(`/pharmacy/sales/${saleId}/print-data`)).status).toBe(401);
    expect((await print(k.t.adminEast, saleId)).status).toBe(404);
    expect((await print(k.t.adminB, saleId)).status).toBe(404);
  });

  it('Rate is the price of one unit without GST and Amount the line total with GST (qty 5, rate 9.52, GST 5%, amount 50.00)', async () => {
    const supplier = await k.supplier();
    const m = await k.medicine({ name: 'Rate Check Tablet', gstRateBp: 500 });
    await k.receive(m.id, supplier, { enteredQuantity: 5 });
    const sale = await k
      .http()
      .post('/pharmacy/sales')
      .set(k.as(k.t.pharmacist))
      .set('Idempotency-Key', `rate-${k.stamp}-key`)
      .send({
        lines: [{ medicineId: m.id, unit: 'LOOSE', quantity: 5 }],
        payments: [{ paymentModeId: k.modes.cash, amountPaise: 5_000 }],
      });
    expect(sale.status).toBe(201);
    const r = await print(k.t.pharmacist, sale.body.id, 'TEXT');
    expect(r.body.lines[0]).toMatchObject({
      quantity: 5,
      unit: 'LOOSE',
      ratePaise: 952,
      taxablePaise: 4_762,
      gstRateBp: 500,
      lineTotalPaise: 5_000,
    });
    const row = (r.body.text as string).split('\n').find((l) => l.includes('Rate Check Tablet'))!;
    expect(row).toContain('9.52');
    expect(row).toMatch(/\s5\s+50\.00$/);
    // two strips of 100.00 at 12%: 178.57 without GST, so 89.29 each (rounded to the paisa)
    const strips = await print(k.t.pharmacist, saleId, 'A4');
    expect(strips.body.lines[0].ratePaise).toBe(8_929);
    expect(strips.body.lines[0].taxablePaise).toBe(17_857);
  });
});
