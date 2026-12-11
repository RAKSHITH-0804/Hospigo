import 'reflect-metadata';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

/** Pharmacy Part 10: the counter sale over HTTP (hospigo_test). */
describe('Pharmacy counter sale (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  let supplier: string;
  let seq = 0;
  const key = () => `sale-${k.stamp}-${(seq += 1)}-key`;

  const sell = (token: string, body: Record<string, unknown>, idem: string | null = key()) => {
    const r = k.http().post('/pharmacy/sales').set(k.as(token));
    if (idem) r.set('Idempotency-Key', idem);
    return r.send(body);
  };
  const quote = (token: string, body: Record<string, unknown>) =>
    k.http().post('/pharmacy/sales/quote').set(k.as(token)).send(body);
  const cash = (amountPaise: number) => [{ paymentModeId: k.modes.cash, amountPaise }];
  /** A medicine with `packs` packs of 10 in one batch (MRP 100.00 a pack). */
  const stocked = async (
    packs: number,
    med: Record<string, unknown> = {},
    lot: Record<string, unknown> = {},
  ) => {
    const m = await k.medicine(med);
    const r = await k.receive(m.id, supplier, { enteredQuantity: packs, ...lot });
    expect(r.status).toBe(201);
    const batch = await k.owner.pharmacyStockBatch.findFirstOrThrow({
      where: { tenantId: k.A.tenant, medicineId: m.id },
      orderBy: { createdAt: 'desc' },
    });
    return { m, batch };
  };
  const onHand = async (batchId: string) =>
    (await k.owner.pharmacyStockBatch.findFirstOrThrow({ where: { id: batchId } })).quantityOnHand;

  beforeAll(async () => {
    k = await bootBillingKit('P10');
    supplier = await k.supplier();
    expect((await k.profile()).status).toBe(200);
  });
  afterAll(async () => k.close());

  describe('quote', () => {
    it('prices a strip, loose tablets and a box; GST is inside the MRP; earliest expiry is suggested', async () => {
      const { m } = await stocked(10, { gstRateBp: 1200, packsPerBox: 5 });
      const r = await quote(k.t.pharmacist, {
        lines: [
          { medicineId: m.id, unit: 'STRIP', quantity: 1 },
          { medicineId: m.id, unit: 'LOOSE', quantity: 3 },
          { medicineId: m.id, unit: 'BOX', quantity: 1 },
        ],
      });
      expect(r.status).toBe(200);
      const [strip, loose, box] = r.body.lines;
      expect(strip).toMatchObject({
        amountPaise: 10_000,
        ratePaise: 8_929,
        unitRatePaise: 8_929,
        gstPaise: 1_071,
        gstRateBp: 1200,
        listUnitPricePaise: 10_000,
      });
      expect(loose).toMatchObject({
        amountPaise: 3_000,
        quantityUnits: 3,
        // three tablets: the price of ONE tablet without GST (same as the bill print)
        unitRatePaise: Math.round(loose.ratePaise / 3),
        listUnitPricePaise: 1_000,
      });
      expect(box).toMatchObject({ amountPaise: 50_000, quantityUnits: 50 });
      expect(r.body.totals).toMatchObject({
        totalPaise: 63_000,
        mrpTotalPaise: 63_000,
        roundOffPaise: 0,
      });
      expect(r.body.totals.taxablePaise + r.body.totals.gstPaise).toBe(63_000);
      // nothing was written
      expect(await k.owner.pharmacySale.count({ where: { tenantId: k.A.tenant } })).toBe(0);
    });

    it('splits a line over batches, earliest expiry first, and a named batch overrides', async () => {
      const m = await k.medicine();
      await k.receive(m.id, supplier, {
        enteredQuantity: 1,
        expiry: '06/2027',
        batchNumber: 'EARLY',
      });
      await k.receive(m.id, supplier, {
        enteredQuantity: 5,
        expiry: '12/2030',
        batchNumber: 'LATE',
      });
      const r = await quote(k.t.pharmacist, {
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 3 }],
      });
      expect(
        r.body.lines.map((l: { batchNumber: string; quantity: number }) => [
          l.batchNumber,
          l.quantity,
        ]),
      ).toEqual([
        ['EARLY', 1],
        ['LATE', 2],
      ]);
      const late = await k.owner.pharmacyStockBatch.findFirstOrThrow({
        where: { tenantId: k.A.tenant, medicineId: m.id, batchNumber: 'LATE' },
      });
      const o = await quote(k.t.pharmacist, {
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 2, batchId: late.id }],
      });
      expect(o.body.lines.map((l: { batchNumber: string }) => l.batchNumber)).toEqual(['LATE']);
    });

    it('the batch list of a medicine for the counter: earliest expiry first, nothing inside the stop window, empty batches left out', async () => {
      const m = await k.medicine();
      for (const [batchNumber, expiry, qty] of [
        ['LATER', '12/2030', 2],
        ['SOON', '04/2027', 3],
        ['TOONEAR', '02/2027', 4],
      ] as const) {
        await k.receive(m.id, supplier, { enteredQuantity: qty, expiry, batchNumber });
      }
      const r = await k
        .http()
        .get(`/pharmacy/counter/medicines/${m.id}/batches`)
        .set(k.as(k.t.pharmacist));
      expect(r.status).toBe(200);
      expect(
        r.body.items.map((b: { batchNumber: string; units: number }) => [b.batchNumber, b.units]),
      ).toEqual([
        ['SOON', 30],
        ['LATER', 20],
      ]);
      expect(Object.keys(r.body.items[0]).sort()).toEqual([
        'batchNumber',
        'expiryDate',
        'id',
        'units',
      ]);
      // a batch of it can be named in a quote
      const quoteNamed = await quote(k.t.pharmacist, {
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 1, batchId: r.body.items[1].id }],
      });
      expect(quoteNamed.body.lines[0].batchNumber).toBe('LATER');
      // hospital B does not see the medicine; a receptionist is refused
      expect(
        (await k.http().get(`/pharmacy/counter/medicines/${m.id}/batches`).set(k.as(k.t.adminB)))
          .body.items ?? [],
      ).toEqual([]);
      expect(
        (
          await k
            .http()
            .get(`/pharmacy/counter/medicines/${m.id}/batches`)
            .set(k.as(k.t.receptionist))
        ).status,
      ).toBe(403);
    });

    it('a batch inside the stop window (3 months) is never suggested and cannot be named; one day outside is sold', async () => {
      const m = await k.medicine();
      await k.receive(m.id, supplier, {
        enteredQuantity: 4,
        expiry: '02/2027',
        batchNumber: 'INSIDE',
      }); // 28 Feb 2027 < 5 Mar 2027
      await k.receive(m.id, supplier, {
        enteredQuantity: 4,
        expiry: '04/2027',
        batchNumber: 'OUTSIDE',
      });
      const inside = await k.owner.pharmacyStockBatch.findFirstOrThrow({
        where: { tenantId: k.A.tenant, medicineId: m.id, batchNumber: 'INSIDE' },
      });
      const r = await quote(k.t.pharmacist, {
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }],
      });
      expect(r.body.lines[0].batchNumber).toBe('OUTSIDE');
      const named = await quote(k.t.pharmacist, {
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 1, batchId: inside.id }],
      });
      expect(named.status).toBe(409);
      expect(named.body.reason).toBe('BATCH_TOO_NEAR_EXPIRY');
      // the medicine's own window of 0 months sells it until its last day
      await k
        .http()
        .put(`/pharmacy/medicines/${m.id}`)
        .set(k.as(k.t.admin))
        .send({ expiryStopMonths: 0 });
      const zero = await quote(k.t.pharmacist, {
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 1, batchId: inside.id }],
      });
      expect(zero.status).toBe(200);
    });

    it('refuses: GST not set, unknown medicine, loose when not allowed, a box with no box size, too much', async () => {
      const noGst = await stocked(2, { gstRateBp: undefined });
      const r1 = await quote(k.t.pharmacist, {
        lines: [{ medicineId: noGst.m.id, unit: 'STRIP', quantity: 1 }],
      });
      expect([r1.status, r1.body.reason]).toEqual([409, 'GST_NOT_SET']);
      const syrup = await stocked(2, { unitsPerPack: 1 });
      const r2 = await quote(k.t.pharmacist, {
        lines: [{ medicineId: syrup.m.id, unit: 'LOOSE', quantity: 1 }],
      });
      expect([r2.status, r2.body.reason]).toEqual([400, 'LOOSE_NOT_ALLOWED']);
      const r3 = await quote(k.t.pharmacist, {
        lines: [{ medicineId: syrup.m.id, unit: 'BOX', quantity: 1 }],
      });
      expect([r3.status, r3.body.reason]).toEqual([400, 'UNIT_NOT_AVAILABLE']);
      const small = await stocked(1);
      // short of entered stock the sale goes on (negative stock): 11 tablets asked, 10 entered, 1 goes out as not yet entered
      const r4 = await quote(k.t.pharmacist, {
        lines: [{ medicineId: small.m.id, unit: 'LOOSE', quantity: 11 }],
      });
      expect([
        r4.status,
        r4.body.lines[0].stockShortUnits,
        r4.body.lines[0].stockEnteredUnits,
      ]).toEqual([200, 1, 10]);
      const r5 = await quote(k.t.pharmacist, {
        lines: [{ medicineId: 'nope', unit: 'LOOSE', quantity: 1 }],
      });
      expect(r5.status).toBe(400);
      expect((await quote(k.t.pharmacist, { lines: [] })).status).toBe(400);
      expect(
        (
          await quote(k.t.pharmacist, {
            lines: [{ medicineId: small.m.id, unit: 'PACK', quantity: 1 }],
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await quote(k.t.pharmacist, {
            lines: [{ medicineId: small.m.id, unit: 'STRIP', quantity: 0 }],
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await quote(k.t.pharmacist, {
            extra: 1,
            lines: [{ medicineId: small.m.id, unit: 'STRIP', quantity: 1 }],
          })
        ).status,
      ).toBe(400);
    });

    it('a medicine switched off for this branch cannot be sold there', async () => {
      const { m } = await stocked(2);
      await k
        .http()
        .put(`/pharmacy/medicines/${m.id}/branches/${k.A.main}`)
        .set(k.as(k.t.admin))
        .send({ enabled: false });
      const r = await quote(k.t.pharmacist, {
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }],
      });
      expect([r.status, r.body.reason]).toEqual([409, 'MEDICINE_NOT_AVAILABLE']);
    });
  });

  describe('the sale', () => {
    it('sells for cash: bill number, stock down, ledger rows, paid status; the same key answers the same bill', async () => {
      const { m, batch } = await stocked(10);
      const body = {
        customer: { name: 'Meera Nair', phone: '9876543210' },
        lines: [{ medicineId: m.id, unit: 'LOOSE', quantity: 4 }],
        payments: cash(4_000),
      };
      const idem = key();
      const res = await sell(k.t.pharmacist, body, idem);
      expect(res.status).toBe(201);
      expect(res.body.saleNumber).toMatch(/^PB\/2026-27\/\d{5}$/);
      expect(res.body).toMatchObject({
        totalPaise: 4_000,
        paidPaise: 4_000,
        duePaise: 0,
        paymentStatus: 'PAID',
        customerName: 'Meera Nair',
        replay: false,
      });
      expect(res.body.lines[0]).toMatchObject({
        quantityUnits: 4,
        amountPaise: 4_000,
        batchId: batch.id,
      });
      expect(await onHand(batch.id)).toBe(100 - 4);
      const ledger = await k.owner.pharmacyLedgerEntry.findMany({
        where: { saleId: res.body.id },
        orderBy: { entryType: 'asc' },
      });
      expect(ledger.map((l) => [l.entryType, l.amountPaise])).toEqual([
        ['CHARGE', 4_000],
        ['PAYMENT', 4_000],
      ]);
      const move = await k.owner.pharmacyStockMovement.findMany({
        where: { referenceId: res.body.id },
      });
      expect(move).toHaveLength(1);
      expect(move[0]).toMatchObject({
        movementType: 'SALE',
        quantityDelta: -4,
        referenceType: 'PHARMACY_SALE',
      });

      const again = await sell(k.t.pharmacist, body, idem);
      expect(again.status).toBe(201);
      expect(again.body.id).toBe(res.body.id);
      expect(again.body.replay).toBe(true);
      expect(await onHand(batch.id)).toBe(96);
      expect(
        await k.owner.pharmacySale.count({ where: { tenantId: k.A.tenant, idempotencyKey: idem } }),
      ).toBe(1);
      // the same key with a different basket is refused, nothing written
      const other = await sell(
        k.t.pharmacist,
        {
          ...body,
          lines: [{ medicineId: m.id, unit: 'LOOSE', quantity: 5 }],
          payments: cash(5_000),
        },
        idem,
      );
      expect([other.status, other.body.reason]).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
      expect(await onHand(batch.id)).toBe(96);
      // the walk-in is remembered by phone: the next sale reuses the customer
      const next = await sell(k.t.pharmacist, {
        customer: { name: 'M Nair', phone: '9876543210' },
        lines: body.lines,
        payments: cash(4_000),
      });
      expect(next.body.customerId).toBe(res.body.customerId);
    });

    it('needs an Idempotency-Key and a body of known fields', async () => {
      const { m } = await stocked(1);
      const line = [{ medicineId: m.id, unit: 'LOOSE', quantity: 1 }];
      expect(
        (await sell(k.t.pharmacist, { lines: line, payments: cash(1_000) }, null)).status,
      ).toBe(400);
      expect(
        (await sell(k.t.pharmacist, { lines: line, payments: cash(1_000) }, 'short')).status,
      ).toBe(400);
      expect((await sell(k.t.pharmacist, { lines: line })).status).toBe(400);
      expect(
        (await sell(k.t.pharmacist, { lines: line, payments: cash(1_000), billedBy: 'x' })).status,
      ).toBe(400);
    });

    it('split payment (cash and UPI) works; UPI needs a reference; paying too little or too much is refused', async () => {
      const { m, batch } = await stocked(2);
      const line = [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }];
      const noRef = await sell(k.t.pharmacist, {
        lines: line,
        payments: [{ paymentModeId: k.modes.upi, amountPaise: 10_000 }],
      });
      expect([noRef.status, noRef.body.reason]).toEqual([400, 'REFERENCE_REQUIRED']);
      const short = await sell(k.t.pharmacist, { lines: line, payments: cash(9_999) });
      expect([short.status, short.body.reason]).toEqual([409, 'CREDIT_NOT_ALLOWED']);
      const over = await sell(k.t.pharmacist, { lines: line, payments: cash(10_001) });
      expect([over.status, over.body.reason]).toEqual([400, 'PAYMENT_EXCEEDS_TOTAL']);
      const other = await sell(k.t.pharmacist, {
        lines: line,
        payments: [{ paymentModeId: k.modes.cashB, amountPaise: 10_000 }],
      });
      expect([other.status, other.body.reason]).toEqual([400, 'PAYMENT_MODE_INVALID']);
      expect(await onHand(batch.id)).toBe(20); // nothing was taken by any refusal
      const ok = await sell(k.t.pharmacist, {
        lines: line,
        payments: [
          { paymentModeId: k.modes.cash, amountPaise: 6_000 },
          { paymentModeId: k.modes.upi, amountPaise: 4_000, referenceNo: 'UPI-REF-1' },
        ],
      });
      expect(ok.status).toBe(201);
      expect(
        ok.body.payments.map((p: { modeName: string; amountPaise: number }) => [
          p.modeName,
          p.amountPaise,
        ]),
      ).toEqual([
        ['Cash', 6_000],
        ['UPI', 4_000],
      ]);
      expect(ok.body.paymentStatus).toBe('PAID');
    });

    it('round-off applies to the bill total only and is shown on its own', async () => {
      await k
        .http()
        .put('/pharmacy/billing-settings')
        .set(k.as(k.t.admin))
        .send({ roundingMode: 'NEAREST' });
      const { m } = await stocked(2, {}, { mrpPerPackPaise: 10_345 });
      const line = [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }];
      const q = await quote(k.t.pharmacist, { lines: line });
      expect(q.body.totals).toMatchObject({ totalPaise: 10_300, roundOffPaise: -45 });
      const s = await sell(k.t.pharmacist, { lines: line, payments: cash(10_300) });
      expect(s.body).toMatchObject({
        totalPaise: 10_300,
        roundOffPaise: -45,
        paymentStatus: 'PAID',
      });
      expect(s.body.lines[0].lineTotalPaise).toBe(10_345);
      await k
        .http()
        .put('/pharmacy/billing-settings')
        .set(k.as(k.t.admin))
        .send({ roundingMode: 'NONE' });
    });

    it('without a business profile no bill can be made (the other hospital has none yet)', async () => {
      const m = await k.medicine({}, k.t.adminB);
      const r = await k
        .http()
        .post('/pharmacy/sales')
        .set(k.as(k.t.adminB))
        .set('Idempotency-Key', key())
        .send({
          lines: [{ medicineId: m.id, unit: 'LOOSE', quantity: 1 }],
          payments: [{ paymentModeId: k.modes.cashB, amountPaise: 1_000 }],
        });
      expect([r.status, r.body.reason]).toEqual([409, 'PROFILE_MISSING']);
    });

    it('two sellers of the last strip: both sell (one of them as stock not yet entered); the shelf shows exactly what was sold', async () => {
      const { m, batch } = await stocked(1);
      const line = [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }];
      const [a, b] = await Promise.all([
        sell(k.t.pharmacist, { lines: line, payments: cash(10_000) }),
        sell(k.t.admin, { lines: line, payments: cash(10_000) }),
      ]);
      expect([a.status, b.status]).toEqual([201, 201]);
      // 10 entered, 20 sold: the ledger and the batch agree on -10
      expect(await onHand(batch.id)).toBe(-10);
    });

    it('two sellers of the last strip of a Schedule H1 medicine: one succeeds, the other is refused, stock never goes below zero', async () => {
      const { m, batch } = await stocked(1, { schedule: 'H1' });
      const line = [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }];
      const register = [
        {
          lineIndex: 0,
          patientName: 'Ravi K',
          patientAge: 41,
          patientAddress: '4 Lake View, Mysuru',
          prescriberName: 'Dr. S. Hegde',
          prescriberRegNo: 'KMC-998',
          rxDate: '2026-12-04',
        },
      ];
      const [a, b] = await Promise.all([
        sell(k.t.pharmacist, { lines: line, register, payments: cash(10_000) }),
        sell(k.t.admin, { lines: line, register, payments: cash(10_000) }),
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(await onHand(batch.id)).toBe(0);
    });

    it('the same key sent twice at the same moment makes one bill', async () => {
      const { m, batch } = await stocked(3);
      const body = {
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }],
        payments: cash(10_000),
      };
      const idem = key();
      const [a, b] = await Promise.all([
        sell(k.t.pharmacist, body, idem),
        sell(k.t.pharmacist, body, idem),
      ]);
      expect([a.status, b.status]).toEqual([201, 201]);
      expect(a.body.id).toBe(b.body.id);
      expect(await onHand(batch.id)).toBe(20);
    });

    it('a price change needs the right, a reason, and may only lower the price; original, new price, reason and user are kept', async () => {
      const { m } = await stocked(5);
      const line = (over: Record<string, unknown>) => [
        { medicineId: m.id, unit: 'STRIP', quantity: 2, ...over },
      ];
      const noReason = await sell(k.t.pharmacist, {
        lines: line({ unitPricePaise: 9_000 }),
        payments: cash(18_000),
      });
      expect([noReason.status, noReason.body.reason]).toEqual([400, 'REASON_REQUIRED']);
      const above = await sell(k.t.pharmacist, {
        lines: line({ unitPricePaise: 10_001, priceChangeReason: 'x' }),
        payments: cash(20_002),
      });
      expect([above.status, above.body.reason]).toEqual([400, 'PRICE_ABOVE_MRP']);
      const same = await sell(k.t.pharmacist, {
        lines: line({ unitPricePaise: 10_000 }),
        payments: cash(20_000),
      });
      expect(same.body.lines[0].priceChanged).toBe(false);
      const ok = await sell(k.t.pharmacist, {
        lines: line({ unitPricePaise: 9_000, priceChangeReason: 'Regular customer, near expiry' }),
        payments: cash(18_000),
      });
      expect(ok.status).toBe(201);
      expect(ok.body.lines[0]).toMatchObject({
        priceChanged: true,
        originalUnitPricePaise: 10_000,
        enteredUnitPricePaise: 9_000,
        priceChangeReason: 'Regular customer, near expiry',
        amountPaise: 18_000,
      });
      expect(ok.body.billedBy).toBeTruthy();
      expect(ok.body.mrpTotalPaise).toBe(20_000);
      // a person without the price-change right is refused
      const limited = await k.limitedSeller();
      const denied = await sell(limited, {
        lines: line({ quantity: 1, unitPricePaise: 9_000, priceChangeReason: 'x' }),
        payments: cash(9_000),
      });
      expect([denied.status, denied.body.reason]).toEqual([409, 'PRICE_CHANGE_NOT_ALLOWED']);
    });

    it('Schedule H1 needs the register details; with them the line and the register entry are saved together', async () => {
      const { m } = await stocked(3, { schedule: 'H1' });
      const line = [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }];
      const missing = await sell(k.t.pharmacist, {
        customer: { name: 'Ravi K' },
        lines: line,
        payments: cash(10_000),
      });
      expect([missing.status, missing.body.field]).toEqual([400, 'register.0.patientAddress']);
      expect((await quote(k.t.pharmacist, { lines: line })).body.lines[0].needsRegister).toBe(true);
      const reg = {
        lineIndex: 0,
        patientName: 'Ravi K',
        patientAge: 41,
        patientAddress: '4 Lake View, Mysuru',
        prescriberName: 'Dr. S. Hegde',
        prescriberRegNo: 'KMC-998',
        rxDate: '2026-12-04',
      };
      const ok = await sell(k.t.pharmacist, {
        lines: line,
        register: [reg],
        payments: cash(10_000),
      });
      expect(ok.status).toBe(201);
      const row = await k.owner.pharmacyScheduleRegisterEntry.findFirstOrThrow({
        where: { saleId: ok.body.id },
      });
      expect(row).toMatchObject({
        patientName: 'Ravi K',
        prescriberRegNo: 'KMC-998',
        schedule: 'H1',
        quantityUnits: 10,
      });
    });

    it('a prescription line carries the units it asks for, and the counter finds medicines by id, not by name', async () => {
      const { m } = await stocked(4);
      const r = await k.rx({ lines: 1 });
      const detail = await k
        .http()
        .get(`/pharmacy/prescriptions/${r.consultationId}`)
        .set(k.as(k.t.pharmacist));
      // 1 tablet, 3 times a day, 5 days
      expect(detail.body.lines[0].prescribedUnits).toBe(15);
      expect(detail.body.lines[0].totalDose).toBe('15 tablets');
      const byId = await k
        .http()
        .get('/pharmacy/counter/medicines')
        .query({ ids: m.id })
        .set(k.as(k.t.pharmacist));
      expect(byId.status).toBe(200);
      expect(byId.body.items.map((x: { id: string }) => x.id)).toEqual([m.id]);
      expect(byId.body.items[0].canSell).toBe(true);
      expect(byId.body.items[0].blockedReason).toBeNull();
      const other = await k
        .http()
        .get('/pharmacy/counter/medicines')
        .query({ ids: m.id })
        .set(k.as(k.t.adminB));
      expect(other.body.items ?? []).toEqual([]);
    });

    it('a sale made on a prescription takes the patient and doctor from it and marks the lines given', async () => {
      const { m } = await stocked(4, { schedule: 'H1' });
      const r = await k.rx({ lines: 2 });
      const body = {
        prescriptionId: r.consultationId,
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 1, prescriptionItemId: r.itemIds[0] }],
        register: [{ lineIndex: 0, patientAddress: '9 Temple Road' }],
        payments: cash(10_000),
      };
      const res = await sell(k.t.pharmacist, body);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        patientId: r.patientId,
        doctorName: 'Dr. A. Rao',
        customerName: r.name,
      });
      const reg = await k.owner.pharmacyScheduleRegisterEntry.findFirstOrThrow({
        where: { saleId: res.body.id },
      });
      expect(reg).toMatchObject({
        prescriberName: 'Dr. A. Rao',
        prescriberRegNo: 'KMC-12345',
        patientName: r.name,
      });
      const state = await k.owner.pharmacyRxLineState.findFirstOrThrow({
        where: { prescriptionItemId: r.itemIds[0]! },
      });
      expect(state.state).toBe('GIVEN');
      expect(
        await k.owner.pharmacyRxLineState.count({ where: { prescriptionItemId: r.itemIds[1]! } }),
      ).toBe(0);
      // the customer is the patient; the purchase history shows the bill
      const hist = await k
        .http()
        .get(`/pharmacy/customers/${res.body.customerId}/purchases`)
        .set(k.as(k.t.pharmacist));
      expect(hist.body.items[0].saleNumber).toBe(res.body.saleNumber);
      // an item of another prescription is refused; so is a prescription of another branch's hospital
      const other = await k.rx({ lines: 1 });
      const bad = await sell(k.t.pharmacist, {
        prescriptionId: r.consultationId,
        lines: [
          { medicineId: m.id, unit: 'STRIP', quantity: 1, prescriptionItemId: other.itemIds[0] },
        ],
        register: [{ lineIndex: 0, patientAddress: 'x' }],
        payments: cash(10_000),
      });
      expect([bad.status, bad.body.reason]).toEqual([400, 'ITEM_NOT_ON_PRESCRIPTION']);
      const foreign = await sell(k.t.adminB, {
        prescriptionId: r.consultationId,
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }],
        payments: [{ paymentModeId: k.modes.cashB, amountPaise: 1 }],
      });
      expect([404, 400, 409]).toContain(foreign.status);
    });

    it('credit: only a customer an admin marked, only with the right, inside the limit', async () => {
      const { m, batch } = await stocked(10);
      const staff = await k.owner.pharmacyCustomer.create({
        data: {
          tenantId: k.A.tenant,
          name: 'Sister Anita',
          customerType: 'STAFF',
          staffUserId: k.staffUserId,
          creditAllowed: true,
          creditLimitPaise: 15_000,
        },
      });
      const line = [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }];
      const first = await sell(k.t.pharmacist, {
        customer: { id: staff.id },
        lines: line,
        payments: [],
      });
      expect(first.status).toBe(201);
      expect(first.body).toMatchObject({ paidPaise: 0, duePaise: 10_000, paymentStatus: 'UNPAID' });
      const part = await sell(k.t.pharmacist, {
        customer: { id: staff.id },
        lines: [{ medicineId: m.id, unit: 'LOOSE', quantity: 3 }],
        payments: cash(1_000),
      });
      expect(part.body).toMatchObject({
        paidPaise: 1_000,
        duePaise: 2_000,
        paymentStatus: 'PART_PAID',
      });
      const over = await sell(k.t.pharmacist, {
        customer: { id: staff.id },
        lines: line,
        payments: [],
      });
      expect([over.status, over.body.reason, over.body.outstandingPaise]).toEqual([
        409,
        'CREDIT_LIMIT_EXCEEDED',
        12_000,
      ]);
      // a walk-in is never on credit, even with a made-up id
      const walk = await sell(k.t.pharmacist, {
        customer: { name: 'Someone' },
        lines: line,
        payments: [],
      });
      expect([walk.status, walk.body.reason]).toEqual([409, 'CREDIT_NOT_ALLOWED']);
      const limited = await k.limitedSeller();
      const noRight = await sell(limited, {
        customer: { id: staff.id },
        lines: [{ medicineId: m.id, unit: 'LOOSE', quantity: 1 }],
        payments: [],
      });
      expect([noRight.status, noRight.body.reason]).toEqual([403, 'CREDIT_RIGHT_MISSING']);
      expect(await onHand(batch.id)).toBe(100 - 10 - 3);
    });

    it('a department supply is no longer possible: the kind and the department name are refused', async () => {
      const { m } = await stocked(2);
      const line = [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }];
      const body = { lines: line, payments: cash(10_000) };
      expect(
        (
          await sell(k.t.admin, {
            ...body,
            kind: 'DEPARTMENT_SUPPLY',
            departmentName: 'Operation Theatre',
          })
        ).status,
      ).toBe(400);
      expect((await sell(k.t.admin, { ...body, departmentName: 'Operation Theatre' })).status).toBe(
        400,
      );
      expect((await sell(k.t.admin, { ...body, kind: 'SALE' })).status).toBe(201);
    });
  });

  describe('who may see what', () => {
    it('hospital staff outside the pharmacy are refused everywhere; no token is 401', async () => {
      const routes: Array<[string, string]> = [
        ['get', '/pharmacy/counter/medicines?q=ab'],
        ['get', '/pharmacy/counter/payment-modes'],
        ['get', '/pharmacy/counter/medicines/abc123/batches'],
        ['post', '/pharmacy/sales/quote'],
        ['post', '/pharmacy/sales'],
        ['get', '/pharmacy/sales'],
        ['get', '/pharmacy/sales/mine'],
        ['get', '/pharmacy/sales/abc123'],
        ['get', '/pharmacy/customers/abc123/purchases'],
      ];
      for (const [method, url] of routes) {
        const call = (token?: string) => {
          const r = (
            k.http() as unknown as Record<string, (u: string) => import('supertest').Test>
          )[method]!(url);
          if (token) r.set(k.as(token));
          return r.send(method === 'get' ? undefined : {});
        };
        expect({ url, s: (await call()).status }).toEqual({ url, s: 401 });
        for (const token of [k.t.receptionist, k.t.nobody]) {
          expect({ url, s: (await call(token)).status }).toEqual({ url, s: 403 });
        }
      }
    });

    it('a pharmacist opens only the bills they made and cannot list or total sales; an admin sees all; other branches and hospitals see none', async () => {
      const { m } = await stocked(3);
      const line = [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }];
      const mine = await sell(k.t.pharmacist, { lines: line, payments: cash(10_000) });
      const adminsBill = await sell(k.t.admin, { lines: line, payments: cash(10_000) });
      const get = (token: string, id: string) =>
        k.http().get(`/pharmacy/sales/${id}`).set(k.as(token));
      expect((await get(k.t.pharmacist, mine.body.id)).status).toBe(200);
      expect((await get(k.t.pharmacist, adminsBill.body.id)).status).toBe(404);
      expect((await get(k.t.admin, mine.body.id)).status).toBe(200);
      expect((await get(k.t.adminEast, mine.body.id)).status).toBe(404);
      expect((await get(k.t.adminB, mine.body.id)).status).toBe(404);
      expect((await k.http().get('/pharmacy/sales').set(k.as(k.t.pharmacist))).status).toBe(403);
      const list = await k
        .http()
        .get('/pharmacy/sales')
        .set(k.as(k.t.admin))
        .query({ q: mine.body.saleNumber });
      expect(list.body.items.map((i: { id: string }) => i.id)).toEqual([mine.body.id]);
      const east = await k.http().get('/pharmacy/sales').set(k.as(k.t.adminEast));
      expect(east.body.total).toBe(0);
      const b = await k.http().get('/pharmacy/sales').set(k.as(k.t.adminB));
      expect(b.body.total).toBe(0);
      const paid = await k
        .http()
        .get('/pharmacy/sales')
        .set(k.as(k.t.admin))
        .query({ status: 'PAID', from: '2020-01-01', to: '2099-12-31' });
      expect(paid.body.total).toBeGreaterThan(0);
    });

    it('the payment modes are also open to a person who only takes dues payments or only makes returns, not to others', async () => {
      const modes = (token: string) =>
        k.http().get('/pharmacy/counter/payment-modes').set(k.as(token));
      expect((await modes(k.t.settler)).status).toBe(200);
      expect((await modes(k.t.returner)).status).toBe(200);
      expect((await modes(k.t.receptionist)).status).toBe(403);
    });

    it('sales/mine lists only the bills of the caller (a pharmacist and an admin each see their own), with filters and paging', async () => {
      const { m } = await stocked(3);
      const line = [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }];
      const pharmacistBill = await sell(k.t.pharmacist, { lines: line, payments: cash(10_000) });
      const adminBill = await sell(k.t.admin, { lines: line, payments: cash(10_000) });
      const mineOf = (token: string, query: Record<string, string> = {}) =>
        k.http().get('/pharmacy/sales/mine').set(k.as(token)).query(query);
      const p = await mineOf(k.t.pharmacist, { from: '2020-01-01', to: '2099-12-31' });
      expect(p.status).toBe(200);
      const ids = p.body.items.map((i: { id: string }) => i.id);
      expect(ids).toContain(pharmacistBill.body.id);
      expect(ids).not.toContain(adminBill.body.id);
      const a = await mineOf(k.t.admin, { q: adminBill.body.saleNumber });
      expect(a.body.items.map((i: { id: string }) => i.id)).toEqual([adminBill.body.id]);
      // the pharmacist cannot find the admin's bill by its number
      const none = await mineOf(k.t.pharmacist, { q: adminBill.body.saleNumber });
      expect(none.body.items).toEqual([]);
      // another branch and another hospital have made none
      expect((await mineOf(k.t.adminEast)).body.total).toBe(0);
      expect((await mineOf(k.t.adminB)).body.total).toBe(0);
      // a status that does not fit gives none
      expect(
        (await mineOf(k.t.pharmacist, { status: 'UNPAID', q: pharmacistBill.body.saleNumber })).body
          .items,
      ).toEqual([]);
    });

    it('a medicine that cannot be sold says why: GST not set or out of stock', async () => {
      const noGst = await stocked(2, { name: 'Qwexa Nogst Tablet', gstRateBp: undefined });
      const none = await k.medicine({ name: 'Qwexa Nostock Tablet' });
      const r = await k
        .http()
        .get('/pharmacy/counter/medicines')
        .set(k.as(k.t.pharmacist))
        .query({ q: 'qwexa' });
      const why = Object.fromEntries(
        r.body.items.map((x: { name: string; blockedReason: string | null; canSell: boolean }) => [
          x.name,
          [x.canSell, x.blockedReason],
        ]),
      );
      expect(why).toEqual({
        'Qwexa Nogst Tablet': [false, 'GST_NOT_SET'],
        'Qwexa Nostock Tablet': [false, 'OUT_OF_STOCK'],
      });
      expect(noGst.m.id).toBeTruthy();
      expect(none.id).toBeTruthy();
      // (a batch already past its date cannot be received, so the EXPIRED reason is covered by the web mapping spec)
    });

    it('the counter search finds medicines by name or code with what can be sold now', async () => {
      const { m } = await stocked(2, { name: 'Zyxo Counter Tablet' });
      const r = await k
        .http()
        .get('/pharmacy/counter/medicines')
        .set(k.as(k.t.pharmacist))
        .query({ q: 'zyxo count' });
      expect(r.body.items[0]).toMatchObject({
        id: m.id,
        sellableUnits: 20,
        mrpPerPackPaise: 10_000,
        gstSet: true,
        canSell: true,
      });
      expect(
        (
          await k
            .http()
            .get('/pharmacy/counter/medicines')
            .set(k.as(k.t.pharmacist))
            .query({ q: 'z' })
        ).body.items,
      ).toEqual([]);
      const other = await k
        .http()
        .get('/pharmacy/counter/medicines')
        .set(k.as(k.t.adminB))
        .query({ q: 'zyxo count' });
      expect(other.body.items).toEqual([]);
      const modes = await k.http().get('/pharmacy/counter/payment-modes').set(k.as(k.t.pharmacist));
      expect(modes.body.items.map((x: { code: string }) => x.code).sort()).toEqual(['CASH', 'UPI']);
    });
  });

  describe('the money is append-only', () => {
    it('even the owner cannot edit or delete a bill, a line, a payment or the ledger', async () => {
      const { m } = await stocked(2);
      const s = await sell(k.t.pharmacist, {
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }],
        payments: cash(10_000),
      });
      const id = s.body.id as string;
      const attempts = [
        k.owner.$executeRawUnsafe(`UPDATE pharmacy_sales SET total_paise = 1 WHERE id = '${id}'`),
        k.owner.$executeRawUnsafe(`UPDATE pharmacy_sales SET paid_paise = 0 WHERE id = '${id}'`),
        k.owner.$executeRawUnsafe(`DELETE FROM pharmacy_sales WHERE id = '${id}'`),
        k.owner.$executeRawUnsafe(
          `UPDATE pharmacy_sale_lines SET amount_paise = 1 WHERE sale_id = '${id}'`,
        ),
        k.owner.$executeRawUnsafe(`DELETE FROM pharmacy_sale_lines WHERE sale_id = '${id}'`),
        k.owner.$executeRawUnsafe(
          `UPDATE pharmacy_sale_payments SET amount_paise = 1 WHERE sale_id = '${id}'`,
        ),
        k.owner.$executeRawUnsafe(`DELETE FROM pharmacy_ledger_entries WHERE sale_id = '${id}'`),
        k.owner.$executeRawUnsafe(
          `UPDATE pharmacy_ledger_entries SET amount_paise = 1 WHERE sale_id = '${id}'`,
        ),
      ];
      for (const a of attempts) await expect(a).rejects.toThrow();
      const still = await k.owner.pharmacySale.findFirstOrThrow({ where: { id } });
      expect(still).toMatchObject({ totalPaise: 10_000, paidPaise: 10_000, paymentStatus: 'PAID' });
    });

    it('a sale that does not equal its lines is refused at commit; an H1 line without a register entry too', async () => {
      const { m, batch } = await stocked(2, { schedule: 'H1' });
      const profile = await k.owner.pharmacyBusinessProfile.findFirstOrThrow({
        where: { tenantId: k.A.tenant },
      });
      const user = await k.owner.user.findFirstOrThrow({ where: { tenantId: k.A.tenant } });
      const mk = (lineTaxable: number, schedule: string) =>
        k.owner.$transaction(async (tx) => {
          const sale = await tx.pharmacySale.create({
            data: {
              tenantId: k.A.tenant,
              branchId: k.A.main,
              profileId: profile.id,
              saleNumber: `X-${k.tag()}`,
              financialYear: 2026,
              mrpTotalPaise: 100,
              taxablePaise: 90,
              gstPaise: 10,
              totalPaise: 100,
              billedBy: user.id,
              idempotencyKey: `raw-${k.tag()}-key`,
              requestHash: 'h',
            },
          });
          await tx.pharmacySaleLine.create({
            data: {
              tenantId: k.A.tenant,
              saleId: sale.id,
              lineNo: 1,
              medicineId: m.id,
              medicineName: 'x',
              schedule,
              batchId: batch.id,
              batchNumber: batch.batchNumber,
              expiryDate: batch.expiryDate,
              unitLevel: 'LOOSE',
              quantityEntered: 1,
              quantityUnits: 1,
              unitsPerPack: 10,
              mrpPerPackPaise: 1000,
              listAmountPaise: 100,
              amountPaise: 100,
              gstRateBp: 1200,
              taxablePaise: lineTaxable,
              gstPaise: 100 - lineTaxable,
              lineTotalPaise: 100,
            },
          });
        });
      await expect(mk(80, 'NONE')).rejects.toThrow(/sale amounts must equal/);
      await expect(mk(90, 'H1')).rejects.toThrow(/register entry/);
      await expect(mk(90, 'NONE')).resolves.toBeUndefined();
    });
  });
});
