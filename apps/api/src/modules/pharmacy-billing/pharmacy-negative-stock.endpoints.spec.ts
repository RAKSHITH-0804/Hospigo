import 'reflect-metadata';
import {
  BILLING_TODAY,
  bootBillingKit,
  type BillingKit,
} from '../../database/pharmacy-billing-test-kit';

/**
 * Pharmacy negative stock (hospigo_test): billing continues when the shelf count is short. The shortfall goes into the
 * nearest-expiry batch that is not expired (it goes below 0), a receipt offsets it, Schedule H1 and X are refused,
 * a return reverses it, the reports leave it out of the stock value and count it.
 */
describe('Pharmacy negative stock (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  let supplier: string;
  let seq = 0;
  const key = () => `neg-${k.stamp}-${(seq += 1)}-key`;
  const cash = (amountPaise: number) => [{ paymentModeId: k.modes.cash, amountPaise }];
  const sell = (token: string, body: Record<string, unknown>) =>
    k.http().post('/pharmacy/sales').set(k.as(token)).set('Idempotency-Key', key()).send(body);
  const quote = (token: string, body: Record<string, unknown>) =>
    k.http().post('/pharmacy/sales/quote').set(k.as(token)).send(body);
  const onHand = async (batchId: string) =>
    (await k.owner.pharmacyStockBatch.findFirstOrThrow({ where: { id: batchId } })).quantityOnHand;
  /** the cache must equal the sum of the movements (the ledger adds up) */
  const ledgerSum = async (batchId: string) =>
    (
      await k.owner.pharmacyStockMovement.aggregate({
        where: { batchId },
        _sum: { quantityDelta: true },
      })
    )._sum.quantityDelta ?? 0;
  /** `packs` packs of 10 tablets in one batch (MRP 100.00 a pack, 10.00 a tablet). */
  const stocked = async (
    packs: number,
    med: Record<string, unknown> = {},
    lot: Record<string, unknown> = {},
  ) => {
    const m = await k.medicine({ canBeSoldLoose: true, ...med });
    const r = await k.receive(m.id, supplier, { enteredQuantity: packs, ...lot });
    expect(r.status).toBe(201);
    const batch = await k.owner.pharmacyStockBatch.findFirstOrThrow({
      where: { tenantId: k.A.tenant, medicineId: m.id },
      orderBy: { createdAt: 'desc' },
    });
    return { m, batch };
  };
  /** any user of hospital A (a movement and a cancelled audit need a person) */
  const userId = async () =>
    (await k.owner.user.findFirstOrThrow({ where: { tenantId: k.A.tenant } })).id;
  const loose = (medicineId: string, quantity: number) => [{ medicineId, unit: 'LOOSE', quantity }];
  const register = {
    lineIndex: 0,
    patientName: 'Ravi K',
    patientAge: 41,
    patientAddress: '4 Lake View, Mysuru',
    prescriberName: 'Dr. S. Hegde',
    prescriberRegNo: 'KMC-998',
    rxDate: '2026-12-04',
  };

  beforeAll(async () => {
    k = await bootBillingKit('NEG');
    supplier = await k.supplier();
    expect((await k.profile()).status).toBe(200);
  });
  afterAll(async () => k.close());

  describe('a sale with a shortfall', () => {
    it('is allowed: 20 entered, 30 sold; one SALE movement of 30; the batch shows -10; the ledger adds up', async () => {
      const { m, batch } = await stocked(2);
      // the quote already says how much goes out as stock not yet entered
      const q = await quote(k.t.pharmacist, { lines: loose(m.id, 30) });
      expect(q.status).toBe(200);
      expect(q.body.lines[0]).toMatchObject({
        quantityUnits: 30,
        stockEnteredUnits: 20,
        stockShortUnits: 10,
      });
      const res = await sell(k.t.pharmacist, { lines: loose(m.id, 30), payments: cash(30_000) });
      expect(res.status).toBe(201);
      expect(res.body.totalPaise).toBe(30_000);
      expect(await onHand(batch.id)).toBe(-10);
      expect(await ledgerSum(batch.id)).toBe(-10);
      const moves = await k.owner.pharmacyStockMovement.findMany({
        where: { referenceType: 'PHARMACY_SALE', referenceId: res.body.id },
      });
      expect(moves.map((x) => [x.movementType, x.quantityDelta, x.quantityAfter])).toEqual([
        ['SALE', -30, -10],
      ]);
    });

    it('goes to the batch with the nearest expiry that is not expired, even when a later batch is also empty', async () => {
      const m = await k.medicine({ canBeSoldLoose: true });
      expect(
        (await k.receive(m.id, supplier, { enteredQuantity: 1, expiry: '06/2027' })).status,
      ).toBe(201);
      expect(
        (await k.receive(m.id, supplier, { enteredQuantity: 1, expiry: '12/2031' })).status,
      ).toBe(201);
      const batches = await k.owner.pharmacyStockBatch.findMany({
        where: { tenantId: k.A.tenant, medicineId: m.id },
        orderBy: { expiryDate: 'asc' },
      });
      const res = await sell(k.t.pharmacist, { lines: loose(m.id, 25), payments: cash(25_000) });
      expect(res.status).toBe(201);
      // 10 from the earlier batch, 10 from the later one, the 5 short sit on the NEAREST expiry
      expect(await onHand(batches[0]!.id)).toBe(-5);
      expect(await onHand(batches[1]!.id)).toBe(0);
      expect(await ledgerSum(batches[0]!.id)).toBe(-5);
    });

    it('is refused for Schedule H1 and X with a clear reason, and nothing is written', async () => {
      for (const schedule of ['H1', 'NARCOTIC']) {
        const { m, batch } = await stocked(1, { schedule });
        const body = { lines: loose(m.id, 11), register: [register], payments: cash(11_000) };
        const q = await quote(k.t.pharmacist, { lines: loose(m.id, 11) });
        expect([q.status, q.body.reason]).toEqual([409, 'STOCK_SHORT_RESTRICTED']);
        const res = await sell(k.t.pharmacist, body);
        expect([res.status, res.body.reason]).toEqual([409, 'STOCK_SHORT_RESTRICTED']);
        expect(await onHand(batch.id)).toBe(10);
        expect(
          await k.owner.pharmacySale.count({ where: { saleNumber: res.body.saleNumber ?? '-' } }),
        ).toBe(0);
      }
    });

    it('is refused with NO_SELLABLE_BATCH when the medicine has no batch at all (nothing was ever received)', async () => {
      const m = await k.medicine({ canBeSoldLoose: true });
      const res = await sell(k.t.pharmacist, { lines: loose(m.id, 1), payments: cash(1_000) });
      expect([res.status, res.body.reason]).toEqual([409, 'NO_SELLABLE_BATCH']);
    });

    it('skips a batch inside the expiry stop window, like any sale: the shortfall goes to the next batch a normal sale would use', async () => {
      const m = await k.medicine({ canBeSoldLoose: true });
      // 01/2027 ends on 31 Jan 2027: inside the 3 month window of 8 Dec 2026; 12/2031 is outside it
      expect(
        (await k.receive(m.id, supplier, { enteredQuantity: 1, expiry: '01/2027' })).status,
      ).toBe(201);
      expect(
        (await k.receive(m.id, supplier, { enteredQuantity: 1, expiry: '12/2031' })).status,
      ).toBe(201);
      const batches = await k.owner.pharmacyStockBatch.findMany({
        where: { tenantId: k.A.tenant, medicineId: m.id },
        orderBy: { expiryDate: 'asc' },
      });
      const res = await sell(k.t.pharmacist, { lines: loose(m.id, 25), payments: cash(25_000) });
      expect(res.status).toBe(201);
      expect(await onHand(batches[0]!.id)).toBe(10);
      expect(await onHand(batches[1]!.id)).toBe(-15);
    });

    // OPEN DECISION (11 Dec 2026): the sale IS refused, but the counter list still says canSell: true because its
    // sellableUnits ignores the expiry stop window. The test states the intended rule; it is marked `failing` until the
    // behaviour is decided (it turns red when the behaviour is fixed, so the marker cannot be forgotten).
    it.failing(
      'is refused when every batch is inside the stop window or expired, and the counter list does not offer it',
      async () => {
        const m = await k.medicine({ canBeSoldLoose: true });
        expect(
          (await k.receive(m.id, supplier, { enteredQuantity: 1, expiry: '01/2027' })).status,
        ).toBe(201);
        const res = await sell(k.t.pharmacist, { lines: loose(m.id, 25), payments: cash(25_000) });
        expect([res.status, res.body.reason]).toEqual([409, 'NO_SELLABLE_BATCH']);
        const list = await k
          .http()
          .get('/pharmacy/counter/medicines')
          .set(k.as(k.t.pharmacist))
          .query({ ids: m.id });
        expect(list.body.items[0]).toMatchObject({ canSell: false, shortfallOk: false });
      },
    );

    it('still refuses a GST-less medicine, and a named batch that does not hold the units', async () => {
      const noGst = await stocked(2, { gstRateBp: undefined });
      const r1 = await quote(k.t.pharmacist, { lines: loose(noGst.m.id, 25) });
      expect([r1.status, r1.body.reason]).toEqual([409, 'GST_NOT_SET']);
      const { m, batch } = await stocked(1);
      const r2 = await quote(k.t.pharmacist, {
        lines: [{ medicineId: m.id, unit: 'LOOSE', quantity: 11, batchId: batch.id }],
      });
      expect([r2.status, r2.body.reason]).toEqual([409, 'INSUFFICIENT_STOCK']);
    });

    it('a second short sale goes further below zero, and the counter list says the medicine can still be sold', async () => {
      const { m, batch } = await stocked(1);
      expect(
        (await sell(k.t.pharmacist, { lines: loose(m.id, 15), payments: cash(15_000) })).status,
      ).toBe(201);
      expect(await onHand(batch.id)).toBe(-5);
      expect(
        (await sell(k.t.pharmacist, { lines: loose(m.id, 5), payments: cash(5_000) })).status,
      ).toBe(201);
      expect(await onHand(batch.id)).toBe(-10);
      const list = await k
        .http()
        .get('/pharmacy/counter/medicines')
        .set(k.as(k.t.pharmacist))
        .query({ ids: m.id });
      expect(list.body.items[0]).toMatchObject({
        sellableUnits: 0,
        canSell: true,
        shortfallOk: true,
        blockedReason: null,
      });
    });
  });

  describe('receiving goods offsets it', () => {
    it('a receipt of 100 over -10: 90 on the new batch, 0 on the old one, the info line before and the cleared units after', async () => {
      const { m, batch } = await stocked(1);
      expect(
        (await sell(k.t.pharmacist, { lines: loose(m.id, 20), payments: cash(20_000) })).status,
      ).toBe(201);
      expect(await onHand(batch.id)).toBe(-10);
      const line = {
        medicineId: m.id,
        batchNumber: `T${k.stamp}`.slice(0, 20),
        expiry: '12/2031',
        enteredUnit: 'PACK',
        enteredQuantity: 10,
        freeQuantity: 0,
        enteredPricePaise: 5_000,
        mrpPerPackPaise: 10_000,
      };
      const preview = await k
        .http()
        .post('/pharmacy/stock/receipts/preview')
        .set(k.as(k.t.admin))
        .send({ lines: [line] });
      expect(preview.status).toBe(200);
      expect(preview.body.lines[0]).toMatchObject({
        quantityUnits: 100,
        negativeUnits: 10,
        negativeCleared: 10,
        unitsAfterOffset: 90,
      });
      const res = await k
        .http()
        .post('/pharmacy/stock/receipts')
        .set(k.as(k.t.admin))
        .set('Idempotency-Key', `rcv-${key()}`)
        .send({
          supplierId: supplier,
          supplierInvoiceNo: `INV-${key()}`,
          receivedDate: BILLING_TODAY,
          lines: [line],
        });
      expect(res.status).toBe(201);
      expect(res.body.negativeCleared).toEqual([{ medicineId: m.id, units: 10 }]);
      const fresh = await k.owner.pharmacyStockBatch.findFirstOrThrow({
        where: {
          tenantId: k.A.tenant,
          medicineId: m.id,
          batchNumber: line.batchNumber.toUpperCase(),
        },
      });
      expect(await onHand(fresh.id)).toBe(90);
      expect(await onHand(batch.id)).toBe(0);
      expect(await ledgerSum(fresh.id)).toBe(90);
      expect(await ledgerSum(batch.id)).toBe(0);
      // the purchase is still one movement of 100; the offset is two ADJUSTMENT movements with a reason
      const moves = await k.owner.pharmacyStockMovement.findMany({
        where: { batchId: { in: [fresh.id, batch.id] } },
        orderBy: { createdAt: 'asc' },
      });
      expect(moves.map((x) => [x.movementType, x.quantityDelta])).toEqual(
        expect.arrayContaining([
          ['PURCHASE', 100],
          ['ADJUSTMENT', -10],
          ['ADJUSTMENT', 10],
        ]),
      );
      expect(moves.find((x) => x.movementType === 'ADJUSTMENT')!.reason).toContain(
        'Negative stock cleared',
      );
    });

    it('a receipt of 6 over -10 covers only 6: the new batch shows 0 and the old one stays at -4, still flagged', async () => {
      const { m, batch } = await stocked(1);
      expect(
        (await sell(k.t.pharmacist, { lines: loose(m.id, 20), payments: cash(20_000) })).status,
      ).toBe(201);
      const res = await k.receive(m.id, supplier, {
        enteredUnit: 'UNIT',
        enteredQuantity: 6,
        expiry: '12/2031',
        batchNumber: `P${k.stamp}`.slice(0, 20),
        enteredPricePaise: 500,
      });
      expect(res.status).toBe(201);
      expect(res.body.negativeCleared).toEqual([{ medicineId: m.id, units: 6 }]);
      expect(await onHand(batch.id)).toBe(-4);
      const fresh = await k.owner.pharmacyStockBatch.findFirstOrThrow({
        where: { tenantId: k.A.tenant, medicineId: m.id, id: { not: batch.id } },
      });
      expect(await onHand(fresh.id)).toBe(0);
      expect(await ledgerSum(batch.id)).toBe(-4);
    });
  });

  describe('a return of a short-stock sale reverses cleanly', () => {
    it('returning 30 of the 30 puts the batch back to 20: no negative left, the ledger adds up', async () => {
      const { m, batch } = await stocked(2);
      const res = await sell(k.t.pharmacist, {
        customer: { name: 'Return Customer', phone: '9333300003' },
        lines: loose(m.id, 30),
        payments: cash(30_000),
      });
      expect(res.status).toBe(201);
      expect(await onHand(batch.id)).toBe(-10);
      const back = await k
        .http()
        .post(`/pharmacy/sales/${res.body.id}/returns`)
        .set(k.as(k.t.pharmacist))
        .set('Idempotency-Key', key())
        .send({
          reason: 'Wrong medicine',
          lines: [{ lineNo: 1, unit: 'LOOSE', quantity: 30 }],
          refunds: cash(30_000),
        });
      expect(back.status).toBe(201);
      expect(await onHand(batch.id)).toBe(20);
      expect(await ledgerSum(batch.id)).toBe(20);
    });

    it('a part return that still leaves the batch negative is accepted (5 of 30 back: -10 becomes -5)', async () => {
      const { m, batch } = await stocked(2);
      const res = await sell(k.t.pharmacist, {
        customer: { name: 'Return Customer', phone: '9333300003' },
        lines: loose(m.id, 30),
        payments: cash(30_000),
      });
      const back = await k
        .http()
        .post(`/pharmacy/sales/${res.body.id}/returns`)
        .set(k.as(k.t.pharmacist))
        .set('Idempotency-Key', key())
        .send({
          reason: 'Wrong medicine',
          lines: [{ lineNo: 1, unit: 'LOOSE', quantity: 5 }],
          refunds: cash(5_000),
        });
      expect(back.status).toBe(201);
      expect(await onHand(batch.id)).toBe(-5);
    });
  });

  describe('negatives come only from a sale shortfall', () => {
    it('a write-off, a manual adjustment that lowers and a transfer out still refuse to go below 0', async () => {
      const { m, batch } = await stocked(1);
      expect(
        (await sell(k.t.pharmacist, { lines: loose(m.id, 15), payments: cash(15_000) })).status,
      ).toBe(201);
      expect(await onHand(batch.id)).toBe(-5);
      // writing off or lowering a negative batch would go further below 0: refused
      const writeOff = await k
        .http()
        .post('/pharmacy/stock/write-offs')
        .set(k.as(k.t.admin))
        .set('Idempotency-Key', key())
        .send({ batchId: batch.id, quantityUnits: 1, reason: 'Broken' });
      expect(writeOff.status).toBeGreaterThanOrEqual(400);
      const adjust = await k
        .http()
        .post(`/pharmacy/stock/batches/${batch.id}/adjust`)
        .set(k.as(k.t.admin))
        .set('Idempotency-Key', key())
        .send({ delta: -1, reason: 'Count' });
      expect(adjust.status).toBeGreaterThanOrEqual(400);
      expect(await onHand(batch.id)).toBe(-5);
    });

    it('the database itself refuses a non-sale movement below 0 (the trigger is the backstop)', async () => {
      const { m, batch } = await stocked(1);
      await expect(
        k.owner.pharmacyStockMovement.create({
          data: {
            tenantId: k.A.tenant,
            branchId: batch.branchId,
            medicineId: m.id,
            batchId: batch.id,
            movementType: 'WRITE_OFF',
            quantityDelta: -11,
            costPerPackPaise: 5_000,
            unitsPerPack: 10,
            reason: 'Too much',
            createdBy: await userId(),
            idempotencyKey: `${key()}-db-key`,
          },
        }),
      ).rejects.toThrow(/not enough stock/);
      expect(await onHand(batch.id)).toBe(10);
    });
  });

  describe('two sales at the same moment', () => {
    it('both are made, in turn; the shelf shows exactly what was sold beyond what was entered', async () => {
      const { m, batch } = await stocked(2);
      const [a, b] = await Promise.all([
        sell(k.t.pharmacist, { lines: loose(m.id, 15), payments: cash(15_000) }),
        sell(k.t.admin, { lines: loose(m.id, 15), payments: cash(15_000) }),
      ]);
      expect([a.status, b.status]).toEqual([201, 201]);
      // 20 entered, 30 sold: -10 whichever sale came first, and the ledger agrees
      expect(await onHand(batch.id)).toBe(-10);
      expect(await ledgerSum(batch.id)).toBe(-10);
    });
  });

  describe('lists and reports', () => {
    it('the stock list shows the negative and can be filtered; the dashboard counts the medicines; the stock value leaves it out and counts it', async () => {
      const { m } = await stocked(1);
      expect(
        (await sell(k.t.pharmacist, { lines: loose(m.id, 15), payments: cash(15_000) })).status,
      ).toBe(201);
      const list = await k
        .http()
        .get('/pharmacy/stock/overview')
        .set(k.as(k.t.admin))
        .query({ filter: 'negative', q: m.code });
      expect(list.status).toBe(200);
      expect(list.body.items[0]).toMatchObject({
        medicineId: m.id,
        negativeUnits: -5,
        hasNegative: true,
        sellableUnits: -5,
        sellable: { negative: true },
      });
      const batches = await k
        .http()
        .get('/pharmacy/stock/batches')
        .set(k.as(k.t.admin))
        .query({ medicineId: m.id, filter: 'all' });
      expect(batches.body.items[0]).toMatchObject({ status: 'NEGATIVE', quantityUnits: -5 });
      const dash = await k.http().get('/pharmacy/dashboard').set(k.as(k.t.admin));
      expect(dash.status).toBe(200);
      expect(dash.body.negativeStock.medicines).toBeGreaterThanOrEqual(1);
      const value = await k.http().get('/pharmacy/reports/stock-value').set(k.as(k.t.admin));
      expect(value.status).toBe(200);
      expect(value.body.negative.medicines).toBeGreaterThanOrEqual(1);
      expect(value.body.negative.units).toBeGreaterThanOrEqual(5);
      // the negative medicine is not part of the value at all
      expect(
        value.body.items.find((i: { medicineId: string }) => i.medicineId === m.id),
      ).toBeUndefined();
    });
  });

  describe('a stock audit counts a negative batch against its negative figure', () => {
    const startAudit = (medicineId: string) =>
      k
        .http()
        .post('/pharmacy/stock/audits')
        .set(k.as(k.t.admin))
        .send({ medicineIds: [medicineId] });
    const countLine = (auditId: string, lineId: string, countedUnits: number) =>
      k
        .http()
        .put(`/pharmacy/stock/audits/${auditId}/counts`)
        .set(k.as(k.t.admin))
        .send({ lines: [{ lineId, countedUnits }] });
    const approve = (auditId: string) =>
      k.http().post(`/pharmacy/stock/audits/${auditId}/approve`).set(k.as(k.t.admin)).send();
    const closeOpen = async () =>
      k.owner.pharmacyStockAudit.updateMany({
        where: { tenantId: k.A.tenant, status: 'OPEN' },
        data: { status: 'CANCELLED', cancelledBy: await userId(), cancelledAt: new Date() },
      });
    afterEach(closeOpen);

    /** 10 entered, 20 sold: the batch is at -10 */
    const negativeBatch = async () => {
      const { m, batch } = await stocked(1);
      expect(
        (await sell(k.t.pharmacist, { lines: loose(m.id, 20), payments: cash(20_000) })).status,
      ).toBe(201);
      expect(await onHand(batch.id)).toBe(-10);
      return { m, batch };
    };

    it('lists the negative batch with its negative figure; counting 0 posts +10 and the batch ends at 0', async () => {
      await closeOpen();
      const { m, batch } = await negativeBatch();
      const started = await startAudit(m.id);
      expect(started.status).toBe(201);
      expect(started.body.lines[0]).toMatchObject({ systemUnits: -10, countedUnits: null });
      const lineId = started.body.lines[0].id as string;
      const counted = await countLine(started.body.id, lineId, 0);
      expect(counted.status).toBe(200);
      expect(counted.body.lines[0]).toMatchObject({ countSystemQuantity: -10, difference: 10 });
      expect((await approve(started.body.id)).status).toBe(200);
      expect(await onHand(batch.id)).toBe(0);
      expect(await ledgerSum(batch.id)).toBe(0);
      const moves = await k.owner.pharmacyStockMovement.findMany({
        where: { batchId: batch.id, movementType: 'ADJUSTMENT' },
      });
      expect(moves.map((x) => x.quantityDelta)).toEqual([10]);
    });

    it('counting 4 against -10 posts +14 and the batch ends at 4', async () => {
      await closeOpen();
      const { m, batch } = await negativeBatch();
      const started = await startAudit(m.id);
      await countLine(started.body.id, started.body.lines[0].id, 4);
      expect((await approve(started.body.id)).status).toBe(200);
      expect(await onHand(batch.id)).toBe(4);
      expect(await ledgerSum(batch.id)).toBe(4);
    });

    it('a sale after the count was typed still blocks the line until it is counted again (the figure moved)', async () => {
      await closeOpen();
      const { m, batch } = await negativeBatch();
      const started = await startAudit(m.id);
      await countLine(started.body.id, started.body.lines[0].id, 0);
      expect(
        (await sell(k.t.pharmacist, { lines: loose(m.id, 5), payments: cash(5_000) })).status,
      ).toBe(201);
      const done = await approve(started.body.id);
      expect([done.status, done.body.reason]).toEqual([409, 'STOCK_MOVED_SINCE_COUNT']);
      expect(await onHand(batch.id)).toBe(-15);
    });

    it('approving twice posts nothing twice', async () => {
      await closeOpen();
      const { m, batch } = await negativeBatch();
      const started = await startAudit(m.id);
      await countLine(started.body.id, started.body.lines[0].id, 0);
      expect((await approve(started.body.id)).status).toBe(200);
      expect((await approve(started.body.id)).status).toBe(200);
      expect(await onHand(batch.id)).toBe(0);
    });

    it("another hospital's admin cannot count or approve this audit", async () => {
      await closeOpen();
      const { m } = await negativeBatch();
      const started = await startAudit(m.id);
      const other = await k
        .http()
        .post(`/pharmacy/stock/audits/${started.body.id}/approve`)
        .set(k.as(k.t.adminB))
        .send();
      expect(other.status).toBeGreaterThanOrEqual(400);
    });
  });

  describe('another hospital', () => {
    it("does not see or change this hospital's negative batch: a sale of its own medicine id is not found", async () => {
      const { m } = await stocked(1);
      const res = await k
        .http()
        .post('/pharmacy/sales')
        .set(k.as(k.t.adminB))
        .set('Idempotency-Key', key())
        .send({
          lines: loose(m.id, 50),
          payments: [{ paymentModeId: k.modes.cashB, amountPaise: 50_000 }],
        });
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).not.toBe(201);
    });
  });
});
