import 'reflect-metadata';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

/** The Pharmacy dashboard: one call, each block only for a person who may see it (hospigo_test). */
describe('Pharmacy dashboard (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  let seq = 0;
  const key = () => `db-${k.stamp}-${(seq += 1)}-key`;
  const cash = (amountPaise: number) => [{ paymentModeId: k.modes.cash, amountPaise }];
  const sell = (token: string, body: Record<string, unknown>) =>
    k.http().post('/pharmacy/sales').set(k.as(token)).set('Idempotency-Key', key()).send(body);
  const dashboard = (token: string) => k.http().get('/pharmacy/dashboard').set(k.as(token));
  let a: { id: string };
  let b: { id: string };

  beforeAll(async () => {
    k = await bootBillingKit('DASH');
    k.clock.set(new Date());
    const supplier = await k.supplier();
    expect((await k.profile()).status).toBe(200);
    a = await k.medicine({ name: 'Dash A', gstRateBp: 1200, reorderLevel: 1000 });
    b = await k.medicine({ name: 'Dash B', gstRateBp: 500 });
    for (const m of [a, b]) await k.receive(m.id, supplier, { enteredQuantity: 40 });
    // a cash bill by the pharmacist, a UPI bill by the admin, one return by the admin
    expect(
      (
        await sell(k.t.pharmacist, {
          lines: [{ medicineId: a.id, unit: 'STRIP', quantity: 2 }],
          payments: cash(20_000),
        })
      ).status,
    ).toBe(201);
    const upiBill = await sell(k.t.admin, {
      lines: [{ medicineId: b.id, unit: 'STRIP', quantity: 1 }],
      payments: [{ paymentModeId: k.modes.upi, amountPaise: 10_000, referenceNo: 'UPI-D1' }],
    });
    expect(upiBill.status).toBe(201);
    const ret = await k
      .http()
      .post(`/pharmacy/sales/${upiBill.body.id}/returns`)
      .set(k.as(k.t.admin))
      .set('Idempotency-Key', key())
      .send({
        reason: 'Wrong strength',
        lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
        refunds: [{ paymentModeId: k.modes.upi, amountPaise: 10_000, referenceNo: 'UPI-D1R' }],
      });
    expect(ret.status).toBe(201);
  });
  afterAll(async () => k.close());

  it('needs a token and a Pharmacy permission', async () => {
    expect((await k.http().get('/pharmacy/dashboard')).status).toBe(401);
    expect((await dashboard(k.t.receptionist)).status).toBe(403);
  });

  it('the Pharmacist gets the daily-work blocks and NO money, stock value or set-up block', async () => {
    const r = await dashboard(k.t.pharmacist);
    expect(r.status).toBe(200);
    expect(r.body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.body).toHaveProperty('prescriptions');
    expect(r.body).toHaveProperty('lowStock');
    expect(r.body).toHaveProperty('expiring');
    expect(r.body).toHaveProperty('dues');
    expect(r.body).toHaveProperty('missingGst');
    for (const secret of [
      'sales',
      'stockValuePaise',
      'setup',
      'topSelling',
      'lastDays',
      'attention',
    ]) {
      expect(r.body).not.toHaveProperty(secret);
    }
    // never a shift card
    expect(JSON.stringify(r.body)).not.toMatch(/shift/i);
  });

  it('the low-stock list names the medicine that is at or below its reorder level', async () => {
    const r = await dashboard(k.t.pharmacist);
    expect(r.body.lowStock.count).toBeGreaterThanOrEqual(1);
    const row = r.body.lowStock.items.find((x: { medicineId: string }) => x.medicineId === a.id);
    expect(row).toMatchObject({ name: 'Dash A', reorderLevel: 1000 });
    expect(row.onHand).toBeLessThanOrEqual(1000);
  });

  it('the Pharmacy Admin gets today money that equals the bills and returns, and the other admin blocks', async () => {
    const r = await dashboard(k.t.admin);
    expect(r.status).toBe(200);
    const sum = await k.owner.pharmacySale.aggregate({
      where: { tenantId: k.A.tenant },
      _sum: { totalPaise: true },
      _count: true,
    });
    expect(r.body.sales).toMatchObject({
      bills: sum._count,
      totalPaise: sum._sum.totalPaise,
      cashPaise: 20_000,
      upiPaise: 10_000,
      creditPaise: 0,
      returnedPaise: 10_000,
      returnCount: 1,
    });
    expect(r.body.lastDays).toHaveLength(7);
    expect(r.body.lastDays[6]).toMatchObject({ netPaise: sum._sum.totalPaise! - 10_000 });
    expect(r.body.topSelling[0]).toMatchObject({ name: 'Dash A', amountPaise: 20_000 });
    expect(r.body.stockValuePaise).toBeGreaterThan(0);
    expect(r.body.setup.total).toBe(6);
    expect(r.body.setup.steps.map((s: { key: string }) => s.key)).toEqual([
      'profile',
      'licences',
      'suppliers',
      'medicines',
      'openingStock',
      'access',
    ]);
    expect(r.body.attention).toMatchObject({ lowStockCount: expect.any(Number) });
    expect(JSON.stringify(r.body)).not.toMatch(/shift/i);
  });

  it('another hospital sees only its own numbers', async () => {
    const r = await dashboard(k.t.adminB);
    expect(r.status).toBe(200);
    expect(r.body.sales?.bills ?? 0).toBe(0);
    expect(r.body.stockValuePaise ?? 0).toBe(0);
  });
});
