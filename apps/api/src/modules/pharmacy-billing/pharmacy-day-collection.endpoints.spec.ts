import 'reflect-metadata';
import ExcelJS from 'exceljs';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

/** Reports > Day collection: money taken at the counter by person, over HTTP (hospigo_test). */
describe('Pharmacy day collection (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  let seq = 0;
  const key = () => `dc-${k.stamp}-${(seq += 1)}-key`;
  const cash = (amountPaise: number) => [{ paymentModeId: k.modes.cash, amountPaise }];
  const post = (token: string, url: string, body: Record<string, unknown>) =>
    k.http().post(url).set(k.as(token)).set('Idempotency-Key', key()).send(body);
  const report = (token: string, query: Record<string, string> = {}) =>
    k.http().get('/pharmacy/reports/day-collection').set(k.as(token)).query(query);
  let a: { id: string };
  let adminId = '';
  let pharmacistId = '';

  beforeAll(async () => {
    k = await bootBillingKit('DCOL');
    k.clock.set(new Date());
    const supplier = await k.supplier();
    expect((await k.profile()).status).toBe(200);
    a = await k.medicine({ name: 'Collect A', gstRateBp: 500 });
    await k.receive(a.id, supplier, { enteredQuantity: 60 });
    // the pharmacist: 1 strip in cash (100.00) and 1 strip half in cash, half in UPI (100.00)
    expect(
      (
        await post(k.t.pharmacist, '/pharmacy/sales', {
          lines: [{ medicineId: a.id, unit: 'STRIP', quantity: 1 }],
          payments: cash(10_000),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await post(k.t.pharmacist, '/pharmacy/sales', {
          lines: [{ medicineId: a.id, unit: 'STRIP', quantity: 1 }],
          payments: [
            { paymentModeId: k.modes.cash, amountPaise: 5_000 },
            { paymentModeId: k.modes.upi, amountPaise: 5_000, referenceNo: 'UPI-C1' },
          ],
        })
      ).status,
    ).toBe(201);
    // the admin: 2 strips of which 60.00 is paid in cash and 140.00 is left on credit (a staff customer)
    const person = await k.newStaff();
    const customer = await post(k.t.admin, '/pharmacy/customers', {
      name: `Sister ${k.tag()}`,
      customerType: 'STAFF',
      staffUserId: person.id,
      creditAllowed: true,
    });
    expect(customer.status).toBe(201);
    const credit = await post(k.t.admin, '/pharmacy/sales', {
      customer: { id: customer.body.id },
      lines: [{ medicineId: a.id, unit: 'STRIP', quantity: 2 }],
      payments: cash(6_000),
    });
    expect(credit.status).toBe(201);
    // the admin takes 20.00 cash and 40.00 UPI on the dues, and returns one strip of the first bill (100.00, cash back)
    const settle = await post(k.t.admin, '/pharmacy/dues/settle', {
      customerId: customer.body.id,
      payments: [
        { paymentModeId: k.modes.cash, amountPaise: 2_000 },
        { paymentModeId: k.modes.upi, amountPaise: 4_000, referenceNo: 'UPI-C2' },
      ],
    });
    expect(settle.status).toBe(201);
    const first = await k.owner.pharmacySale.findFirstOrThrow({
      where: { tenantId: k.A.tenant, customerId: null },
      orderBy: { createdAt: 'asc' },
    });
    const ret = await post(k.t.admin, `/pharmacy/sales/${first.id}/returns`, {
      reason: 'Wrong strength',
      lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
      refunds: cash(10_000),
    });
    expect(ret.status).toBe(201);
    adminId = (await k.owner.pharmacySale.findFirstOrThrow({ where: { id: credit.body.id } }))
      .billedBy;
    pharmacistId = first.billedBy;
  });
  afterAll(async () => k.close());

  it('needs the reports permission: a Pharmacist and a Receptionist are refused, no token is 401', async () => {
    expect((await k.http().get('/pharmacy/reports/day-collection')).status).toBe(401);
    expect((await report(k.t.pharmacist)).status).toBe(403);
    expect((await report(k.t.receptionist)).status).toBe(403);
  });

  it('gives one row per person with cash, UPI, credit, sold, returns and net, and the totals add up', async () => {
    const r = await report(k.t.admin);
    expect(r.status).toBe(200);
    expect(r.body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const p = r.body.rows.find((x: { userId: string }) => x.userId === pharmacistId);
    const m = r.body.rows.find((x: { userId: string }) => x.userId === adminId);
    expect(p).toMatchObject({
      bills: 2,
      cashPaise: 15_000,
      upiPaise: 5_000,
      creditPaise: 0,
      soldPaise: 20_000,
      returns: 0,
      returnedPaise: 0,
      netPaise: 20_000,
    });
    // the admin: one bill of 200.00 (60.00 cash, 140.00 on credit) and the return of 100.00 he made
    expect(m).toMatchObject({
      bills: 1,
      cashPaise: 6_000,
      upiPaise: 0,
      creditPaise: 14_000,
      soldPaise: 20_000,
      returns: 1,
      returnedPaise: 10_000,
      netPaise: 10_000,
    });
    expect(r.body.totals).toMatchObject({
      bills: 3,
      cashPaise: 21_000,
      upiPaise: 5_000,
      creditPaise: 14_000,
      soldPaise: 40_000,
      returnedPaise: 10_000,
      netPaise: 30_000,
    });
    // cash + UPI + other + credit = sold, always
    const t = r.body.totals;
    expect(t.cashPaise + t.upiPaise + t.otherPaise + t.creditPaise).toBe(t.soldPaise);
    // the dues taken later and the refunds are shown apart (they move the drawer and the bank too)
    expect(r.body.later).toMatchObject({
      duesCashPaise: 2_000,
      duesUpiPaise: 4_000,
      refundCashPaise: 10_000,
      refundUpiPaise: 0,
    });
  });

  it('the figures equal the bills and the credit notes in the database to the paisa', async () => {
    const r = await report(k.t.admin);
    const sales = await k.owner.pharmacySale.aggregate({
      where: { tenantId: k.A.tenant },
      _sum: { totalPaise: true },
      _count: true,
    });
    const returns = await k.owner.pharmacyReturn.aggregate({
      where: { tenantId: k.A.tenant },
      _sum: { totalPaise: true },
    });
    expect(r.body.totals.soldPaise).toBe(sales._sum.totalPaise);
    expect(r.body.totals.bills).toBe(sales._count);
    expect(r.body.totals.returnedPaise).toBe(returns._sum.totalPaise);
  });

  it('can be filtered to one person, and to another date (no bills that day)', async () => {
    const one = await report(k.t.admin, { userId: pharmacistId });
    expect(one.body.rows).toHaveLength(1);
    expect(one.body.totals).toMatchObject({ bills: 2, soldPaise: 20_000, cashPaise: 15_000 });
    expect(one.body.later).toMatchObject({ duesCashPaise: 0, refundCashPaise: 0 });
    const old = await report(k.t.admin, { date: '2020-01-01' });
    expect(old.status).toBe(200);
    expect(old.body.rows).toEqual([]);
    expect(old.body.totals.soldPaise).toBe(0);
    expect((await report(k.t.admin, { date: 'not-a-date' })).status).toBe(400);
  });

  it('another hospital sees none of it', async () => {
    const r = await report(k.t.adminB);
    expect(r.status).toBe(200);
    expect(r.body.rows).toEqual([]);
  });

  it('downloads the same numbers as an Excel file', async () => {
    const res = await k
      .http()
      .get('/pharmacy/reports/day-collection/export')
      .set(k.as(k.t.admin))
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on('data', (c: Buffer) => chunks.push(c));
        response.on('end', () => done(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as Buffer);
    const sheet = wb.worksheets[0]!;
    const total = sheet.getRow(sheet.rowCount);
    expect(total.getCell(2).value).toBe('Total');
    expect(total.getCell(4).value).toBe(210);
    expect(total.getCell(5).value).toBe(50);
    expect(total.getCell(8).value).toBe(400);
    expect(
      (await k.http().get('/pharmacy/reports/day-collection/export').set(k.as(k.t.pharmacist)))
        .status,
    ).toBe(403);
  });
});
