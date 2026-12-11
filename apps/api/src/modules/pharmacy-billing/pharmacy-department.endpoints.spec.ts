import 'reflect-metadata';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

/** Pharmacy Part 16: the OT / Emergency restock sale (a bill the patient pays for items the hospital already used). */
describe('Pharmacy department supply (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  let med: { id: string };
  let med2: { id: string };
  let seq = 0;
  const key = () => `dp-${k.stamp}-${(seq += 1)}-key`;
  const cash = (amountPaise: number) => [{ paymentModeId: k.modes.cash, amountPaise }];
  const supply = (
    token: string,
    department: string,
    medicineId: string,
    strips: number,
    over: Record<string, unknown> = {},
  ) =>
    k
      .http()
      .post('/pharmacy/sales')
      .set(k.as(token))
      .set('Idempotency-Key', key())
      .send({
        kind: 'DEPARTMENT_SUPPLY',
        departmentName: department,
        customer: { name: 'Anil Kumar' },
        lines: [{ medicineId, unit: 'STRIP', quantity: strips }],
        payments: cash(strips * 10_000),
        ...over,
      });

  beforeAll(async () => {
    k = await bootBillingKit('P16');
    const supplier = await k.supplier();
    expect((await k.profile()).status).toBe(200);
    med = await k.medicine({ name: 'Suture Pack OT' });
    med2 = await k.medicine({ name: 'Inj Adrenaline' });
    await k.receive(med.id, supplier, { enteredQuantity: 50 });
    await k.receive(med2.id, supplier, { enteredQuantity: 50 });
  });
  afterAll(async () => k.close());

  it('the bill says it was given to the department and the stock leaves with a department reference for Stores to read later', async () => {
    const s = await supply(k.t.admin, 'Operation Theatre', med.id, 2);
    expect(s.status).toBe(201);
    expect(s.body).toMatchObject({
      saleKind: 'DEPARTMENT_SUPPLY',
      departmentName: 'Operation Theatre',
      customerName: 'Anil Kumar',
      paymentStatus: 'PAID',
    });
    const moves = await k.owner.pharmacyStockMovement.findMany({
      where: { referenceId: s.body.id },
    });
    expect(moves.map((m) => [m.movementType, m.referenceType, m.quantityDelta])).toEqual([
      ['SALE', 'DEPARTMENT_SUPPLY', -20],
    ]);
    const print = await k
      .http()
      .get(`/pharmacy/sales/${s.body.id}/print-data`)
      .query({ layout: 'TEXT' })
      .set(k.as(k.t.admin));
    expect(print.body.departmentName).toBe('Operation Theatre');
    expect(print.body.text).toContain(
      'Paid by patient, given to hospital department Operation Theatre',
    );
    expect(print.body.text).toContain('Patient: Anil Kumar');
    // an ordinary bill says nothing of the sort
    const plain = await k
      .http()
      .post('/pharmacy/sales')
      .set(k.as(k.t.admin))
      .set('Idempotency-Key', key())
      .send({
        lines: [{ medicineId: med.id, unit: 'STRIP', quantity: 1 }],
        payments: cash(10_000),
      });
    const plainPrint = await k
      .http()
      .get(`/pharmacy/sales/${plain.body.id}/print-data`)
      .query({ layout: 'TEXT' })
      .set(k.as(k.t.admin));
    expect(plainPrint.body.text).not.toContain('given to hospital department');
  });

  it('needs its own right, a department name and the right kind', async () => {
    const denied = await supply(k.t.pharmacist, 'Emergency', med.id, 1);
    expect([denied.status, denied.body.reason]).toEqual([403, 'DEPARTMENT_RIGHT_MISSING']);
    for (const token of [k.t.receptionist, k.t.nobody])
      expect((await supply(token, 'Emergency', med.id, 1)).status).toBe(403);
    expect((await supply(k.t.admin, '  ', med.id, 1)).status).toBe(400);
    expect((await supply(k.t.admin, 'Emergency', med.id, 1, { kind: 'SALE' })).status).toBe(400);
    expect((await supply(k.t.admin, 'x'.repeat(81), med.id, 1)).status).toBe(400);
  });

  it('keeps department supplies apart from ordinary sales in the list and sums them per department and medicine', async () => {
    await supply(k.t.admin, 'Emergency', med.id, 1);
    await supply(k.t.admin, 'Emergency', med2.id, 3);
    await supply(k.t.admin, 'Operation Theatre', med2.id, 1);
    const list = await k
      .http()
      .get('/pharmacy/sales')
      .set(k.as(k.t.admin))
      .query({ kind: 'DEPARTMENT_SUPPLY' });
    expect(list.body.items.length).toBeGreaterThanOrEqual(4);
    expect(
      list.body.items.every((i: { saleKind: string }) => i.saleKind === 'DEPARTMENT_SUPPLY'),
    ).toBe(true);
    const ordinary = await k
      .http()
      .get('/pharmacy/sales')
      .set(k.as(k.t.admin))
      .query({ kind: 'SALE' });
    expect(ordinary.body.items.every((i: { saleKind: string }) => i.saleKind === 'SALE')).toBe(
      true,
    );
    const sum = await k
      .http()
      .get('/pharmacy/sales/department-summary')
      .set(k.as(k.t.admin))
      .query({ from: '2020-01-01', to: '2099-12-31' });
    const emergency = sum.body.departments.find(
      (d: { department: string }) => d.department === 'Emergency',
    );
    expect(emergency).toMatchObject({ bills: 2, units: 40, totalPaise: 40_000 });
    expect(
      emergency.medicines
        .map((m: { units: number }) => m.units)
        .sort((a: number, b: number) => a - b),
    ).toEqual([10, 30]);
    const ot = sum.body.departments.find(
      (d: { department: string }) => d.department === 'Operation Theatre',
    );
    expect(ot.bills).toBe(2);
    expect(
      (await k.http().get('/pharmacy/sales/department-summary').set(k.as(k.t.pharmacist))).status,
    ).toBe(403);
    expect(
      (await k.http().get('/pharmacy/sales/department-summary').set(k.as(k.t.receptionist))).status,
    ).toBe(403);
    expect(
      (await k.http().get('/pharmacy/sales/department-summary').set(k.as(k.t.adminB))).body
        .departments,
    ).toEqual([]);
    expect(
      (await k.http().get('/pharmacy/sales/department-summary').set(k.as(k.t.adminEast))).body
        .departments,
    ).toEqual([]);
  });

  it('a department supply can be returned like any bill (stock back to the same batch)', async () => {
    const s = await supply(k.t.admin, 'Emergency', med.id, 1);
    const batch = await k.owner.pharmacyStockBatch.findFirstOrThrow({
      where: { tenantId: k.A.tenant, medicineId: med.id },
    });
    const before = batch.quantityOnHand;
    const r = await k
      .http()
      .post(`/pharmacy/sales/${s.body.id}/returns`)
      .set(k.as(k.t.admin))
      .set('Idempotency-Key', key())
      .send({
        reason: 'Not used',
        lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
        refunds: cash(10_000),
      });
    expect(r.status).toBe(201);
    expect(
      (await k.owner.pharmacyStockBatch.findFirstOrThrow({ where: { id: batch.id } }))
        .quantityOnHand,
    ).toBe(before + 10);
  });
});
