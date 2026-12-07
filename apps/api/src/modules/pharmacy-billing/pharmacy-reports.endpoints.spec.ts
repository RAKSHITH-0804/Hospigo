import 'reflect-metadata';
import ExcelJS from 'exceljs';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

/** Pharmacy Part 18: the admin reports and the Pharmacy home summary over HTTP (hospigo_test). */
describe('Pharmacy reports and home (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  let seq = 0;
  const key = () => `rp-${k.stamp}-${(seq += 1)}-key`;
  const cash = (amountPaise: number) => [{ paymentModeId: k.modes.cash, amountPaise }];
  const sell = (token: string, body: Record<string, unknown>) =>
    k.http().post('/pharmacy/sales').set(k.as(token)).set('Idempotency-Key', key()).send(body);
  const get = (token: string, url: string, query: Record<string, string> = {}) =>
    k.http().get(url).set(k.as(token)).query(query);
  let a: { id: string }; // 12%
  let b: { id: string }; // 5%
  let c: { id: string }; // 0%, Schedule H1
  let saleA: { id: string; saleNumber: string; totalPaise: number };
  let returnedPaise = 0;

  beforeAll(async () => {
    k = await bootBillingKit('P18');
    // the sales carry the real database time, so the hospital day of this spec is the real one
    k.clock.set(new Date());
    const supplier = await k.supplier();
    expect((await k.profile()).status).toBe(200);
    a = await k.medicine({ name: 'Report A', gstRateBp: 1200, reorderLevel: 1000 });
    b = await k.medicine({ name: 'Report B', gstRateBp: 500 });
    c = await k.medicine({ name: 'Report C', gstRateBp: 0, schedule: 'H1' });
    for (const m of [a, b, c]) await k.receive(m.id, supplier, { enteredQuantity: 40 });
    // a plain sale, a discounted sale, a price change, an H1 sale, a part-paid credit-style bill is left to other specs
    saleA = (
      await sell(k.t.pharmacist, {
        lines: [
          { medicineId: a.id, unit: 'STRIP', quantity: 2 },
          { medicineId: b.id, unit: 'LOOSE', quantity: 3 },
        ],
        payments: cash(23_000),
      })
    ).body;
    expect(saleA.totalPaise).toBe(23_000);
    const disc = await sell(k.t.admin, {
      lines: [{ medicineId: b.id, unit: 'STRIP', quantity: 1 }],
      billDiscount: { amountPaise: 1_000, reason: 'Staff family' },
      payments: cash(9_000),
    });
    expect(disc.status).toBe(201);
    const change = await sell(k.t.pharmacist, {
      lines: [
        {
          medicineId: a.id,
          unit: 'STRIP',
          quantity: 1,
          unitPricePaise: 9_000,
          priceChangeReason: 'Near expiry',
        },
      ],
      payments: [{ paymentModeId: k.modes.upi, amountPaise: 9_000, referenceNo: 'UPI-R1' }],
    });
    expect(change.status).toBe(201);
    const h1 = await sell(k.t.pharmacist, {
      customer: { name: 'Ravi K' },
      lines: [{ medicineId: c.id, unit: 'STRIP', quantity: 1 }],
      register: [
        {
          lineIndex: 0,
          patientAddress: '4 Lake View',
          prescriberName: 'Dr S',
          prescriberRegNo: 'KMC-1',
          rxDate: '2026-12-01',
        },
      ],
      payments: cash(10_000),
    });
    expect(h1.status).toBe(201);
    const ret = await k
      .http()
      .post(`/pharmacy/sales/${saleA.id}/returns`)
      .set(k.as(k.t.admin))
      .set('Idempotency-Key', key())
      .send({
        reason: 'Wrong strength',
        lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
        refunds: cash(10_000),
      });
    expect(ret.status).toBe(201);
    returnedPaise = ret.body.totalPaise;
  });
  afterAll(async () => k.close());

  it('daily sales: totals equal the bills and the ledger to the paisa; the net is sales less credit notes', async () => {
    const r = await get(k.t.admin, '/pharmacy/reports/daily-sales');
    expect(r.status).toBe(200);
    const sum = await k.owner.pharmacySale.aggregate({
      where: { tenantId: k.A.tenant },
      _sum: { totalPaise: true, gstPaise: true, taxablePaise: true, discountPaise: true },
      _count: true,
    });
    expect(r.body.days).toBe(1);
    expect(r.body.totals).toMatchObject({
      bills: sum._count,
      totalPaise: sum._sum.totalPaise,
      gstPaise: sum._sum.gstPaise,
      taxablePaise: sum._sum.taxablePaise,
      discountPaise: 1_000,
      returns: 1,
      returnedPaise,
      netPaise: sum._sum.totalPaise! - returnedPaise,
    });
    expect(r.body.totals.taxablePaise + r.body.totals.gstPaise + r.body.totals.roundOffPaise).toBe(
      r.body.totals.totalPaise,
    );
    const charge = await k.owner.pharmacyLedgerEntry.aggregate({
      where: { tenantId: k.A.tenant, entryType: 'CHARGE' },
      _sum: { amountPaise: true },
    });
    expect(charge._sum.amountPaise).toBe(r.body.totals.totalPaise);
    expect(r.body.items).toHaveLength(1);
    expect(r.body.items[0].day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // a range with no bills is empty; a reversed or huge range, or a bad date, is refused
    expect(
      (
        await get(k.t.admin, '/pharmacy/reports/daily-sales', {
          from: '2020-01-01',
          to: '2020-01-31',
        })
      ).body.totals.bills,
    ).toBe(0);
    expect(
      (
        await get(k.t.admin, '/pharmacy/reports/daily-sales', {
          from: '2026-12-31',
          to: '2026-12-01',
        })
      ).body.reason,
    ).toBe('DATES_ORDER');
    expect(
      (
        await get(k.t.admin, '/pharmacy/reports/daily-sales', {
          from: '2020-01-01',
          to: '2026-12-31',
        })
      ).body.reason,
    ).toBe('RANGE_TOO_LARGE');
    expect(
      (await get(k.t.admin, '/pharmacy/reports/daily-sales', { from: '2026-13-45' })).body.reason,
    ).toBe('DATE_INVALID');
  });

  it('by payment mode: cash, UPI and refunds add up to the payments and refunds on record', async () => {
    const r = await get(k.t.admin, '/pharmacy/reports/payment-modes');
    const byName = Object.fromEntries(r.body.items.map((i: { name: string }) => [i.name, i]));
    const paid = await k.owner.pharmacySalePayment.aggregate({
      where: { tenantId: k.A.tenant },
      _sum: { amountPaise: true },
    });
    expect(r.body.totals.salesPaise).toBe(paid._sum.amountPaise);
    expect(byName.UPI).toMatchObject({ salesPaise: 9_000, refundsPaise: 0 });
    expect(byName.Cash.refundsPaise).toBe(10_000);
    expect(r.body.totals.netPaise).toBe(paid._sum.amountPaise! - 10_000);
  });

  it('GST summary by rate: tax of the bills less the credit notes, CGST and SGST are the halves, and it downloads as Excel', async () => {
    const r = await get(k.t.admin, '/pharmacy/reports/gst-summary');
    const rates = r.body.items.map((i: { gstRateBp: number }) => i.gstRateBp);
    expect(rates).toEqual([0, 500, 1200]);
    for (const row of r.body.items) {
      expect(row.cgstPaise + row.sgstPaise).toBe(row.gstPaise);
      expect(Math.abs(row.cgstPaise - row.sgstPaise)).toBeLessThanOrEqual(1);
      expect(row.taxablePaise).toBe(row.soldTaxablePaise - row.returnedTaxablePaise);
    }
    const lines = await k.owner.pharmacySaleLine.aggregate({
      where: { tenantId: k.A.tenant },
      _sum: { taxablePaise: true, gstPaise: true },
    });
    const back = await k.owner.pharmacyReturnLine.aggregate({
      where: { tenantId: k.A.tenant },
      _sum: { taxablePaise: true, gstPaise: true },
    });
    expect(r.body.totals.taxablePaise).toBe(lines._sum.taxablePaise! - back._sum.taxablePaise!);
    expect(r.body.totals.gstPaise).toBe(lines._sum.gstPaise! - back._sum.gstPaise!);
    expect(r.body.items.find((i: { gstRateBp: number }) => i.gstRateBp === 0).gstPaise).toBe(0);
    const file = await k
      .http()
      .get('/pharmacy/reports/gst-summary/export')
      .set(k.as(k.t.admin))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (x: Buffer) => chunks.push(x));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toContain('spreadsheetml');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.body as Buffer);
    expect(wb.worksheets[0]!.getRow(1).getCell(1).text).toBe('GST rate %');
    expect(wb.worksheets[0]!.rowCount).toBeGreaterThanOrEqual(5);
  });

  it('returns, discounts, price changes and the register list what happened, with who and why', async () => {
    const ret = await get(k.t.admin, '/pharmacy/reports/returns');
    expect(ret.body.items[0]).toMatchObject({
      saleNumber: saleA.saleNumber,
      reason: 'Wrong strength',
      totalPaise: returnedPaise,
      refundPaise: 10_000,
    });
    expect(ret.body.totals).toMatchObject({ totalPaise: returnedPaise });
    const dis = await get(k.t.admin, '/pharmacy/reports/discounts');
    expect(dis.body.total).toBe(1);
    expect(dis.body.items[0]).toMatchObject({
      discountPaise: 1_000,
      reasons: 'Staff family',
      offerName: null,
    });
    expect(dis.body.totals.discountPaise).toBe(1_000);
    const pc = await get(k.t.admin, '/pharmacy/reports/price-changes');
    expect(pc.body.items).toHaveLength(1);
    expect(pc.body.items[0]).toMatchObject({
      medicineName: 'Report A',
      unit: 'STRIP',
      quantity: 1,
      originalUnitPricePaise: 10_000,
      newUnitPricePaise: 9_000,
      reason: 'Near expiry',
    });
    expect(typeof pc.body.items[0].changedBy).toBe('string');
    const reg = await get(k.t.admin, '/pharmacy/reports/register');
    expect(reg.body.total).toBe(1);
    expect(reg.body.items[0]).toMatchObject({
      medicine: 'Report C',
      schedule: 'H1',
      patientName: 'Ravi K',
      prescriberRegNo: 'KMC-1',
      rxDate: '2026-12-01',
      units: 10,
    });
  });

  it('long lists are paginated in the database (25 a page) with the total of the whole range', async () => {
    for (let i = 0; i < 27; i += 1) {
      const r = await sell(k.t.pharmacist, {
        lines: [
          {
            medicineId: b.id,
            unit: 'LOOSE',
            quantity: 1,
            unitPricePaise: 90,
            priceChangeReason: `Bulk ${i}`,
          },
        ],
        payments: cash(90),
      });
      expect(r.status).toBe(201);
    }
    const p1 = await get(k.t.admin, '/pharmacy/reports/price-changes', { page: '1' });
    const p2 = await get(k.t.admin, '/pharmacy/reports/price-changes', { page: '2' });
    expect([p1.body.total, p1.body.items.length, p2.body.items.length]).toEqual([28, 25, 3]);
    const ids = new Set(
      [...p1.body.items, ...p2.body.items].map((x: { saleId: string }) => x.saleId),
    );
    expect(ids.size).toBe(28);
  });

  it('stock value: at cost and at MRP, summed over the batches on the shelf', async () => {
    const r = await get(k.t.admin, '/pharmacy/reports/stock-value');
    const batches = await k.owner.pharmacyStockBatch.findMany({
      where: { tenantId: k.A.tenant, branchId: k.A.main, quantityOnHand: { gt: 0 } },
    });
    const cost = batches.reduce(
      (n, x) => n + Math.round((x.quantityOnHand * x.costPerPackPaise) / x.unitsPerPack),
      0,
    );
    const mrp = batches.reduce(
      (n, x) => n + Math.round((x.quantityOnHand * x.mrpPerPackPaise) / x.unitsPerPack),
      0,
    );
    expect(r.body.totals).toMatchObject({ costPaise: cost, mrpPaise: mrp, expiredCostPaise: 0 });
    expect(r.body.items.length).toBeGreaterThanOrEqual(3);
    expect(r.body.items[0].costPaise).toBeGreaterThanOrEqual(r.body.items[1].costPaise);
  });

  it('only the right people see the reports; the H1 register has its own right; hospital B and other branches see nothing', async () => {
    const urls = [
      'daily-sales',
      'payment-modes',
      'gst-summary',
      'gst-summary/export',
      'returns',
      'discounts',
      'price-changes',
      'stock-value',
      'register',
    ];
    for (const u of urls) {
      const url = `/pharmacy/reports/${u}`;
      expect({ u, s: (await k.http().get(url)).status }).toEqual({ u, s: 401 });
      for (const token of [k.t.pharmacist, k.t.receptionist, k.t.nobody]) {
        expect({ u, s: (await k.http().get(url).set(k.as(token))).status }).toEqual({ u, s: 403 });
      }
      expect({ u, s: (await k.http().get(url).set(k.as(k.t.admin))).status }).toEqual({
        u,
        s: 200,
      });
    }
    expect((await get(k.t.adminB, '/pharmacy/reports/daily-sales')).body.totals.bills).toBe(0);
    expect((await get(k.t.adminEast, '/pharmacy/reports/daily-sales')).body.totals.bills).toBe(0);
    expect((await get(k.t.adminB, '/pharmacy/reports/register')).body.total).toBe(0);
    expect((await get(k.t.adminB, '/pharmacy/reports/stock-value')).body.total).toBe(0);
    // a person with the reports right but not the register right does not get the register
    const reportsOnly = await k.limitedSeller();
    expect((await get(reportsOnly, '/pharmacy/reports/register')).status).toBe(403);
  });

  it('the home shows only what the person may see, with real numbers (the receptionist sees nothing)', async () => {
    const admin = (await get(k.t.admin, '/pharmacy/home-summary')).body;
    expect(admin.sales.bills).toBeGreaterThanOrEqual(31);
    expect(admin.sales.returnedPaise).toBe(returnedPaise);
    const sum = await k.owner.pharmacySale.aggregate({
      where: { tenantId: k.A.tenant },
      _sum: { totalPaise: true },
    });
    expect(admin.sales.totalPaise).toBe(sum._sum.totalPaise);
    expect(admin.stock.lowStock).toBeGreaterThanOrEqual(1); // medicine A has a reorder level of 1000 units
    expect(admin).toHaveProperty('missingGst', 0);
    expect(admin).toHaveProperty('openShifts', 0);
    const nurse = (await get(k.t.pharmacist, '/pharmacy/home-summary')).body;
    expect(nurse).not.toHaveProperty('sales');
    expect(nurse).toHaveProperty('stock');
    expect(nurse).toHaveProperty('dues');
    expect(nurse).toHaveProperty('myShift', null);
    expect(nurse).not.toHaveProperty('openShifts');
    expect((await get(k.t.receptionist, '/pharmacy/home-summary')).status).toBe(403);
    const missing = await k.medicine({ gstRateBp: undefined, name: 'No GST yet' });
    expect(missing.id).toBeTruthy();
    expect((await get(k.t.admin, '/pharmacy/home-summary')).body.missingGst).toBe(1);
    expect((await get(k.t.adminB, '/pharmacy/home-summary')).body.sales.bills).toBe(0);
  });
});
