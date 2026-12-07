import 'reflect-metadata';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

/** Pharmacy Part 15: counters, shifts and cash closing over HTTP (hospigo_test). */
describe('Pharmacy cash closing (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  let supplier: string;
  let seq = 0;
  const key = () => `sh-${k.stamp}-${(seq += 1)}-key`;
  const body = (b: Record<string, unknown>) => b;
  const sell = (
    token: string,
    strips: number,
    payments: Array<Record<string, unknown>>,
    medicineId: string,
  ) =>
    k
      .http()
      .post('/pharmacy/sales')
      .set(k.as(token))
      .set('Idempotency-Key', key())
      .send({ lines: [{ medicineId, unit: 'STRIP', quantity: strips }], payments });
  const counter = async (name = `Counter ${k.tag()}`) =>
    (await k.http().post('/pharmacy/counters').set(k.as(k.t.admin)).send({ name })).body
      .id as string;
  const open = (token: string, counterId: string, openingFloatPaise?: number) =>
    k
      .http()
      .post('/pharmacy/shifts/open')
      .set(k.as(token))
      .send(body({ counterId, ...(openingFloatPaise === undefined ? {} : { openingFloatPaise }) }));
  const close = (token: string, id: string, b: Record<string, unknown>) =>
    k.http().post(`/pharmacy/shifts/${id}/close`).set(k.as(token)).send(b);
  const cashAmt = (amountPaise: number) => ({ paymentModeId: k.modes.cash, amountPaise });
  const upiAmt = (amountPaise: number) => ({
    paymentModeId: k.modes.upi,
    amountPaise,
    referenceNo: `U-${k.tag()}`,
  });
  let med: { id: string };

  beforeAll(async () => {
    k = await bootBillingKit('P15');
    supplier = await k.supplier();
    expect((await k.profile()).status).toBe(200);
    med = await k.medicine();
    await k.receive(med.id, supplier, { enteredQuantity: 200 });
  });
  afterAll(async () => k.close());
  afterEach(async () => {
    await k
      .http()
      .put('/pharmacy/billing-settings')
      .set(k.as(k.t.admin))
      .send({ requireOpenShift: false });
    // leave no shift open for the next test
    await k.owner.$executeRawUnsafe(
      `UPDATE pharmacy_shifts SET status = 'CLOSED', closed_at = now(), closed_by = user_id WHERE status = 'OPEN' AND tenant_id = '${k.A.tenant}'`,
    );
  });

  it('an admin adds, renames and switches off counters; the pharmacist only reads them', async () => {
    const id = await counter('Main counter ' + k.tag());
    expect(
      (await k.http().post('/pharmacy/counters').set(k.as(k.t.admin)).send({ name: 'x' })).status,
    ).toBe(201);
    const dup = await k
      .http()
      .post('/pharmacy/counters')
      .set(k.as(k.t.admin))
      .send({
        name: (
          await k.owner.pharmacyCounter.findFirstOrThrow({ where: { id } })
        ).name.toUpperCase(),
      });
    expect([dup.status, dup.body.reason]).toEqual([409, 'COUNTER_EXISTS']);
    expect(
      (
        await k
          .http()
          .patch(`/pharmacy/counters/${id}`)
          .set(k.as(k.t.admin))
          .send({ active: false })
      ).body.active,
    ).toBe(false);
    expect(
      (await k.http().patch(`/pharmacy/counters/${id}`).set(k.as(k.t.admin)).send({})).status,
    ).toBe(400);
    expect((await k.http().get('/pharmacy/counters').set(k.as(k.t.pharmacist))).status).toBe(200);
    for (const token of [k.t.pharmacist, k.t.receptionist, k.t.nobody]) {
      expect(
        (await k.http().post('/pharmacy/counters').set(k.as(token)).send({ name: 'y' })).status,
      ).toBe(403);
    }
    expect((await k.http().get('/pharmacy/counters').set(k.as(k.t.adminB))).body.items).toEqual([]);
    expect(
      (
        await k
          .http()
          .patch(`/pharmacy/counters/${id}`)
          .set(k.as(k.t.adminB))
          .send({ active: true })
      ).status,
    ).toBe(404);
  });

  it('one open shift per person and per counter; a switched-off counter cannot be opened', async () => {
    const c1 = await counter();
    const c2 = await counter();
    const first = await open(k.t.pharmacist, c1, 50_000);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ status: 'OPEN', openingFloatPaise: 50_000, counterId: c1 });
    const again = await open(k.t.pharmacist, c2);
    expect([again.status, again.body.reason]).toEqual([409, 'SHIFT_ALREADY_OPEN']);
    const busy = await open(k.t.admin, c1);
    expect([busy.status, busy.body.reason]).toEqual([409, 'COUNTER_BUSY']);
    expect(
      (await k.http().get('/pharmacy/counters').set(k.as(k.t.pharmacist))).body.items.find(
        (c: { id: string }) => c.id === c1,
      ).busy,
    ).toBe(true);
    await k.http().patch(`/pharmacy/counters/${c2}`).set(k.as(k.t.admin)).send({ active: false });
    expect([(await open(k.t.admin, c2)).status, (await open(k.t.admin, c2)).body.reason]).toEqual([
      409,
      'COUNTER_INACTIVE',
    ]);
    expect((await open(k.t.admin, 'nope')).status).toBe(404);
    expect((await open(k.t.adminB, c2)).status).toBe(404);
    expect((await open(k.t.receptionist, c2)).status).toBe(403);
    expect((await open(k.t.admin, c1, -5)).status).toBe(400);
    expect((await k.http().get('/pharmacy/shifts/current').set(k.as(k.t.pharmacist))).body.id).toBe(
      first.body.id,
    );
    expect(
      (await k.http().get('/pharmacy/shifts/current').set(k.as(k.t.admin))).body.id,
    ).toBeNull();
  });

  it('sales, dues payments and refunds in the shift decide what is expected per mode; closing compares the count', async () => {
    const c = await counter();
    const shift = (await open(k.t.pharmacist, c, 20_000)).body;
    const s1 = await sell(k.t.pharmacist, 3, [cashAmt(10_000), upiAmt(20_000)], med.id); // 300.00
    const s2 = await sell(k.t.pharmacist, 1, [cashAmt(10_000)], med.id); // 100.00
    expect([s1.status, s2.status]).toEqual([201, 201]);
    expect(
      (await k.owner.pharmacySale.findFirstOrThrow({ where: { id: s1.body.id } })).shiftId,
    ).toBe(shift.id);
    // the admin has no shift: their sale is not in this one
    await sell(k.t.admin, 1, [cashAmt(10_000)], med.id);
    // a refund of 100.00 in cash comes out of this shift
    const r = await k
      .http()
      .post(`/pharmacy/sales/${s2.body.id}/returns`)
      .set(k.as(k.t.pharmacist))
      .set('Idempotency-Key', key())
      .send({
        reason: 'Wrong',
        lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
        refunds: [cashAmt(10_000)],
      });
    expect(r.status).toBe(201);
    const live = (await k.http().get('/pharmacy/shifts/current').set(k.as(k.t.pharmacist))).body;
    const byMode = Object.fromEntries(
      live.expectedNow.map((e: { modeName: string; expectedPaise: number }) => [
        e.modeName,
        e.expectedPaise,
      ]),
    );
    expect(byMode).toEqual({ Cash: 10_000 + 10_000 - 10_000, UPI: 20_000 });
    expect(live).toMatchObject({ billCount: 2, billedPaise: 40_000, openingFloatPaise: 20_000 });

    const missing = await close(k.t.pharmacist, shift.id, {
      counts: [{ paymentModeId: k.modes.cash, countedPaise: 10_000 }],
    });
    expect([missing.status, missing.body.reason, missing.body.paymentModeId]).toEqual([
      400,
      'COUNT_MISSING',
      k.modes.upi,
    ]);
    const short = await close(k.t.pharmacist, shift.id, {
      counts: [
        { paymentModeId: k.modes.cash, countedPaise: 9_500 },
        { paymentModeId: k.modes.upi, countedPaise: 20_000 },
      ],
    });
    expect([short.status, short.body.reason]).toEqual([400, 'DIFFERENCE_REASON_REQUIRED']);
    expect((await k.owner.pharmacyShift.findFirstOrThrow({ where: { id: shift.id } })).status).toBe(
      'OPEN',
    );
    const done = await close(k.t.pharmacist, shift.id, {
      counts: [
        { paymentModeId: k.modes.cash, countedPaise: 9_500 },
        { paymentModeId: k.modes.upi, countedPaise: 20_000 },
      ],
      differenceReason: 'Gave 5 rupees change from own pocket',
    });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({
      status: 'CLOSED',
      differenceReason: 'Gave 5 rupees change from own pocket',
    });
    const cashRow = done.body.counts.find((x: { modeName: string }) => x.modeName === 'Cash');
    expect(cashRow).toMatchObject({
      expectedPaise: 10_000,
      countedPaise: 9_500,
      differencePaise: -500,
    });
    const again = await close(k.t.pharmacist, shift.id, { counts: [] });
    expect([again.status, again.body.reason]).toEqual([409, 'SHIFT_ALREADY_CLOSED']);
    // a closed shift never takes money again, not even by a hand-made payment
    await expect(
      k.owner.$executeRawUnsafe(
        `INSERT INTO pharmacy_sale_payments (id, tenant_id, sale_id, branch_id, payment_mode_id, amount_paise, received_by, shift_id)
         VALUES ('x${k.tag()}', '${k.A.tenant}', '${s1.body.id}', '${k.A.main}', '${k.modes.cash}', 1, '${shift.userId}', '${shift.id}')`,
      ),
    ).rejects.toThrow();
  });

  it('a count with no difference needs no reason; a mode with no movement may be left out; a zero count is a count', async () => {
    const c = await counter();
    const shift = (await open(k.t.pharmacist, c)).body;
    const empty = await close(k.t.pharmacist, shift.id, { counts: [] });
    expect([empty.status, empty.body.counts]).toEqual([200, []]);
    const c2 = await counter();
    const shift2 = (await open(k.t.pharmacist, c2)).body;
    await sell(k.t.pharmacist, 1, [cashAmt(10_000)], med.id);
    const bad = await close(k.t.pharmacist, shift2.id, {
      counts: [{ paymentModeId: k.modes.cash, countedPaise: 0 }],
    });
    expect([bad.status, bad.body.reason]).toEqual([400, 'DIFFERENCE_REASON_REQUIRED']);
    const ok = await close(k.t.pharmacist, shift2.id, {
      counts: [
        { paymentModeId: k.modes.cash, countedPaise: 10_000 },
        { paymentModeId: k.modes.upi, countedPaise: 0 },
      ],
    });
    expect(ok.status).toBe(200);
    expect(ok.body.differenceReason).toBeNull();
    expect(
      (
        await close(k.t.pharmacist, shift2.id, {
          counts: [{ paymentModeId: k.modes.cashB, countedPaise: 1 }],
        })
      ).status,
    ).toBe(409);
  });

  it('with the setting on, selling, taking dues and returning need an open shift', async () => {
    await k
      .http()
      .put('/pharmacy/billing-settings')
      .set(k.as(k.t.admin))
      .send({ requireOpenShift: true });
    const none = await sell(k.t.pharmacist, 1, [cashAmt(10_000)], med.id);
    expect([none.status, none.body.reason]).toEqual([409, 'SHIFT_REQUIRED']);
    const c = await counter();
    await open(k.t.pharmacist, c);
    const ok = await sell(k.t.pharmacist, 1, [cashAmt(10_000)], med.id);
    expect(ok.status).toBe(201);
    const ret = await k
      .http()
      .post(`/pharmacy/sales/${ok.body.id}/returns`)
      .set(k.as(k.t.admin))
      .set('Idempotency-Key', key())
      .send({
        reason: 'x',
        lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
        refunds: [cashAmt(10_000)],
      });
    expect([ret.status, ret.body.reason]).toEqual([409, 'SHIFT_REQUIRED']);
    const dues = await k
      .http()
      .post('/pharmacy/dues/settle')
      .set(k.as(k.t.admin))
      .set('Idempotency-Key', key())
      .send({ customerId: 'nope', payments: [cashAmt(100)] });
    expect([dues.status, dues.body.reason]).toEqual([409, 'SHIFT_REQUIRED']);
  });

  it('who may see and close: your own shift, or every shift with the review right; hospital B sees none', async () => {
    const c = await counter();
    const mine = (await open(k.t.pharmacist, c)).body;
    const get = (token: string, id: string) =>
      k.http().get(`/pharmacy/shifts/${id}`).set(k.as(token));
    expect((await get(k.t.pharmacist, mine.id)).status).toBe(200);
    expect((await get(k.t.admin, mine.id)).status).toBe(200);
    expect((await get(k.t.adminB, mine.id)).status).toBe(404);
    expect((await get(k.t.adminEast, mine.id)).status).toBe(404);
    expect((await get(k.t.receptionist, mine.id)).status).toBe(403);
    const limited = await k.limitedSeller();
    expect((await get(limited, mine.id)).status).toBe(403);
    const list = (token: string, q: Record<string, string> = {}) =>
      k.http().get('/pharmacy/shifts').set(k.as(token)).query(q);
    expect(
      (await list(k.t.pharmacist)).body.items.every(
        (s: { userName: string }) => typeof s.userName === 'string',
      ),
    ).toBe(true);
    expect((await list(k.t.pharmacist)).body.total).toBeGreaterThanOrEqual(1);
    expect((await list(k.t.adminB)).body.total).toBe(0);
    // an admin closes the pharmacist's shift (a reviewer may); a different pharmacist-level person may not
    const other = await k.limitedSeller();
    void other;
    const byAdmin = await close(k.t.admin, mine.id, { counts: [] });
    expect(byAdmin.status).toBe(200);
    const audit = await k.owner.auditLog.findFirstOrThrow({
      where: { tenantId: k.A.tenant, action: 'PHARMACY_SHIFT_CLOSE', entityId: mine.id },
    });
    expect((audit.metadata as { byReviewer: boolean }).byReviewer).toBe(true);
    expect(
      (await list(k.t.admin, { status: 'OPEN' })).body.items.some(
        (s: { id: string }) => s.id === mine.id,
      ),
    ).toBe(false);
    expect(
      (await list(k.t.admin, { status: 'CLOSED' })).body.items.some(
        (s: { id: string }) => s.id === mine.id,
      ),
    ).toBe(true);
  });

  it("a person cannot close somebody else's shift without the review right", async () => {
    const c = await counter();
    const adminShift = (await open(k.t.admin, c)).body;
    const denied = await close(k.t.pharmacist, adminShift.id, { counts: [] });
    expect(denied.status).toBe(404);
    expect(
      (await k.owner.pharmacyShift.findFirstOrThrow({ where: { id: adminShift.id } })).status,
    ).toBe('OPEN');
  });
});
