import 'reflect-metadata';
import {
  BILLING_NOW,
  bootBillingKit,
  type BillingKit,
} from '../../database/pharmacy-billing-test-kit';

/** Pharmacy Part 14: returns, credit notes and refunds over HTTP (hospigo_test). */
describe('Pharmacy returns (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  let supplier: string;
  let seq = 0;
  const key = () => `rt-${k.stamp}-${(seq += 1)}-key`;
  const cash = (amountPaise: number) => [{ paymentModeId: k.modes.cash, amountPaise }];
  const refundCash = (amountPaise: number) => [{ paymentModeId: k.modes.cash, amountPaise }];
  const sell = (token: string, body: Record<string, unknown>) =>
    k.http().post('/pharmacy/sales').set(k.as(token)).set('Idempotency-Key', key()).send(body);
  const giveBack = (
    token: string,
    saleId: string,
    body: Record<string, unknown>,
    idem: string | null = key(),
  ) => {
    const r = k.http().post(`/pharmacy/sales/${saleId}/returns`).set(k.as(token));
    if (idem) r.set('Idempotency-Key', idem);
    return r.send({ reason: 'Wrong medicine', ...body });
  };
  /** A medicine with `packs` packs, and a paid cash sale of `strips` strips of it. */
  const made = async (
    strips: number,
    packs = 10,
    med: Record<string, unknown> = {},
    lot: Record<string, unknown> = {},
  ) => {
    const m = await k.medicine(med);
    await k.receive(m.id, supplier, { enteredQuantity: packs, ...lot });
    const batch = await k.owner.pharmacyStockBatch.findFirstOrThrow({
      where: { tenantId: k.A.tenant, medicineId: m.id },
    });
    const s = await sell(k.t.pharmacist, {
      customer: { name: 'Return Customer', phone: '9333300003' },
      lines: [{ medicineId: m.id, unit: 'STRIP', quantity: strips }],
      payments: cash(strips * 10_000),
    });
    expect(s.status).toBe(201);
    return { m, batch, sale: s.body };
  };
  const onHand = async (batchId: string) =>
    (await k.owner.pharmacyStockBatch.findFirstOrThrow({ where: { id: batchId } })).quantityOnHand;

  beforeAll(async () => {
    k = await bootBillingKit('P14');
    supplier = await k.supplier();
    expect((await k.profile()).status).toBe(200);
  });
  afterAll(async () => k.close());
  afterEach(async () => {
    k.clock.set(BILLING_NOW);
    await k
      .http()
      .put('/pharmacy/billing-settings')
      .set(k.as(k.t.admin))
      .send({ returnMaxDays: null, returnNeedsApproval: false });
  });

  it('returns a strip: credit note, stock back to the same batch, cash back, ledger rows, the bill still balances', async () => {
    const { batch, sale } = await made(2);
    expect(await onHand(batch.id)).toBe(80);
    const res = await giveBack(k.t.pharmacist, sale.id, {
      lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
      refunds: refundCash(10_000),
    });
    expect(res.status).toBe(201);
    expect(res.body.creditNoteNumber).toMatch(/^CN\/2026-27\/\d{5}$/);
    expect(res.body).toMatchObject({
      totalPaise: 10_000,
      refundPaise: 10_000,
      dueReductionPaise: 0,
      reason: 'Wrong medicine',
      saleNumber: sale.saleNumber,
      replay: false,
    });
    expect(res.body.taxablePaise + res.body.gstPaise).toBe(10_000);
    expect(res.body.lines[0]).toMatchObject({
      saleLineNo: 1,
      quantityUnits: 10,
      amountPaise: 10_000,
      disposition: 'RESTOCK',
    });
    expect(await onHand(batch.id)).toBe(90);
    const moves = await k.owner.pharmacyStockMovement.findMany({
      where: { referenceType: 'PHARMACY_RETURN', referenceId: res.body.id },
    });
    expect(moves.map((x) => [x.movementType, x.quantityDelta, x.batchId])).toEqual([
      ['RETURN', 10, batch.id],
    ]);
    const ledger = await k.owner.pharmacyLedgerEntry.findMany({
      where: { saleId: sale.id },
      orderBy: [{ entryType: 'asc' }],
    });
    expect(ledger.map((l) => [l.entryType, l.amountPaise])).toEqual([
      ['CHARGE', 20_000],
      ['CHARGE_REVERSAL', 10_000],
      ['PAYMENT', 20_000],
      ['REFUND', 10_000],
    ]);
    const row = await k.owner.pharmacySale.findFirstOrThrow({ where: { id: sale.id } });
    expect(row).toMatchObject({
      paidPaise: 20_000,
      refundedPaise: 10_000,
      reversedPaise: 10_000,
      paymentStatus: 'PAID',
    });
    const view = await k.http().get(`/pharmacy/sales/${sale.id}`).set(k.as(k.t.pharmacist));
    expect(view.body.lines[0].returnedUnits).toBe(10);
  });

  it('the refund must be exactly what the customer overpaid, in an active mode with its reference', async () => {
    const { sale } = await made(1);
    const line = [{ lineNo: 1, unit: 'STRIP', quantity: 1 }];
    const none = await giveBack(k.t.pharmacist, sale.id, { lines: line });
    expect([none.status, none.body.reason, none.body.refundPaise]).toEqual([
      400,
      'REFUND_MISMATCH',
      10_000,
    ]);
    const less = await giveBack(k.t.pharmacist, sale.id, {
      lines: line,
      refunds: refundCash(9_999),
    });
    expect([less.status, less.body.reason]).toEqual([400, 'REFUND_MISMATCH']);
    const noRef = await giveBack(k.t.pharmacist, sale.id, {
      lines: line,
      refunds: [{ paymentModeId: k.modes.upi, amountPaise: 10_000 }],
    });
    expect([noRef.status, noRef.body.reason]).toEqual([400, 'REFERENCE_REQUIRED']);
    const wrongMode = await giveBack(k.t.pharmacist, sale.id, {
      lines: line,
      refunds: [{ paymentModeId: k.modes.cashB, amountPaise: 10_000 }],
    });
    expect([wrongMode.status, wrongMode.body.reason]).toEqual([400, 'PAYMENT_MODE_INVALID']);
    expect(await k.owner.pharmacyReturn.count({ where: { saleId: sale.id } })).toBe(0);
    const ok = await giveBack(k.t.pharmacist, sale.id, {
      lines: line,
      refunds: [{ paymentModeId: k.modes.upi, amountPaise: 10_000, referenceNo: 'REFUND-UPI-1' }],
    });
    expect(ok.status).toBe(201);
    expect(ok.body.refunds).toEqual([
      { modeName: 'UPI', amountPaise: 10_000, referenceNo: 'REFUND-UPI-1' },
    ]);
  });

  it('a partial and a loose return: amounts follow the original line, the pieces add up to the line to the paisa, and no more than was sold', async () => {
    const { m, batch, sale } = await made(1, 10, { unitsPerPack: 3 });
    expect(m.id).toBeTruthy();
    // a strip of 3 at 100.00: one tablet is 33.33, 33.33, 33.34 (the last one takes what is left)
    const one = await giveBack(k.t.pharmacist, sale.id, {
      lines: [{ lineNo: 1, unit: 'LOOSE', quantity: 1 }],
      refunds: refundCash(3_333),
    });
    expect(one.status).toBe(201);
    const two = await giveBack(k.t.pharmacist, sale.id, {
      lines: [{ lineNo: 1, unit: 'LOOSE', quantity: 1 }],
      refunds: refundCash(3_334),
    });
    expect(two.status).toBe(201);
    const three = await giveBack(k.t.pharmacist, sale.id, {
      lines: [{ lineNo: 1, unit: 'LOOSE', quantity: 1 }],
      refunds: refundCash(3_333),
    });
    expect(three.status).toBe(201);
    expect(one.body.totalPaise + two.body.totalPaise + three.body.totalPaise).toBe(10_000);
    const row = await k.owner.pharmacySale.findFirstOrThrow({ where: { id: sale.id } });
    expect(row).toMatchObject({
      reversedPaise: 10_000,
      refundedPaise: 10_000,
      paymentStatus: 'PAID',
    });
    const over = await giveBack(k.t.pharmacist, sale.id, {
      lines: [{ lineNo: 1, unit: 'LOOSE', quantity: 1 }],
    });
    expect([over.status, over.body.reason, over.body.remainingUnits]).toEqual([
      409,
      'RETURN_EXCEEDS_SOLD',
      0,
    ]);
    expect(await onHand(batch.id)).toBe(30);
    const history = await k
      .http()
      .get(`/pharmacy/sales/${sale.id}/returns`)
      .set(k.as(k.t.pharmacist));
    expect(history.body.items).toHaveLength(3);
  });

  it('refuses a loose return of a medicine that cannot be sold loose, an unknown line, and nothing', async () => {
    const { sale } = await made(2, 10, { unitsPerPack: 1 });
    const loose = await giveBack(k.t.pharmacist, sale.id, {
      lines: [{ lineNo: 1, unit: 'LOOSE', quantity: 1 }],
    });
    expect([loose.status, loose.body.reason]).toEqual([400, 'LOOSE_NOT_ALLOWED']);
    const bad = await giveBack(k.t.pharmacist, sale.id, {
      lines: [{ lineNo: 9, unit: 'STRIP', quantity: 1 }],
    });
    expect([bad.status, bad.body.reason]).toEqual([400, 'LINE_NOT_FOUND']);
    expect((await giveBack(k.t.pharmacist, sale.id, { lines: [] })).status).toBe(400);
    expect(
      (
        await giveBack(k.t.pharmacist, sale.id, {
          lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
          reason: ' ',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await giveBack(k.t.pharmacist, sale.id, {
          lines: [
            { lineNo: 1, unit: 'STRIP', quantity: 1 },
            { lineNo: 1, unit: 'STRIP', quantity: 1 },
          ],
        })
      ).status,
    ).toBe(400);
  });

  it('a discounted bill is returned at the price paid, and every return together equals the line', async () => {
    const m = await k.medicine();
    await k.receive(m.id, supplier, { enteredQuantity: 10 });
    const s = await k
      .http()
      .post('/pharmacy/sales')
      .set(k.as(k.t.admin))
      .set('Idempotency-Key', key())
      .send({
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 3 }],
        billDiscount: { amountPaise: 1_001, reason: 'Staff' },
        payments: cash(28_999),
      });
    expect(s.status).toBe(201);
    let returned = 0;
    for (const refund of [9_666, 9_667, 9_666]) {
      const r = await giveBack(k.t.pharmacist, s.body.id, {
        lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
        refunds: refundCash(refund),
      });
      expect([r.status, r.body.totalPaise]).toEqual([201, refund]);
      returned += r.body.totalPaise;
    }
    expect(returned).toBe(28_999);
    expect(
      (
        await k.owner.pharmacyReturn.aggregate({
          where: { saleId: s.body.id },
          _sum: { gstPaise: true, taxablePaise: true },
        })
      )._sum,
    ).toEqual({
      gstPaise: s.body.gstPaise,
      taxablePaise: s.body.taxablePaise,
    });
  });

  it('damaged stock goes back and straight on to write-off; the shelf does not get it', async () => {
    const { batch, sale } = await made(2);
    const res = await giveBack(k.t.pharmacist, sale.id, {
      lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1, disposition: 'DAMAGED' }],
      refunds: refundCash(10_000),
    });
    expect(res.status).toBe(201);
    expect(res.body.lines[0].disposition).toBe('DAMAGED');
    expect(await onHand(batch.id)).toBe(80);
    const moves = await k.owner.pharmacyStockMovement.findMany({
      where: { referenceType: 'PHARMACY_RETURN', referenceId: res.body.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(moves.map((x) => [x.movementType, x.quantityDelta])).toEqual([
      ['RETURN', 10],
      ['WRITE_OFF', -10],
    ]);
  });

  it('a batch that has expired since the sale goes to write-off by itself', async () => {
    const m = await k.medicine({ expiryStopMonths: 0 });
    await k.receive(m.id, supplier, { enteredQuantity: 5, expiry: '12/2026' });
    const batch = await k.owner.pharmacyStockBatch.findFirstOrThrow({
      where: { tenantId: k.A.tenant, medicineId: m.id },
    });
    const s = await sell(k.t.pharmacist, {
      lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 1 }],
      payments: cash(10_000),
    });
    expect(s.status).toBe(201);
    k.clock.set(new Date('2027-01-05T10:00:00Z'));
    const res = await giveBack(k.t.pharmacist, s.body.id, {
      lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1, disposition: 'RESTOCK' }],
      refunds: refundCash(10_000),
    });
    expect(res.status).toBe(201);
    expect(res.body.lines[0].disposition).toBe('EXPIRED');
    const moves = await k.owner.pharmacyStockMovement.findMany({
      where: { referenceId: res.body.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(moves.map((x) => x.movementType)).toEqual(['RETURN', 'EXPIRED']);
    expect(await onHand(batch.id)).toBe(40);
  });

  it('on a credit bill the return first lowers what is owed; only the overpaid part goes back as money', async () => {
    const staff = await k.owner.pharmacyCustomer.create({
      data: {
        tenantId: k.A.tenant,
        name: 'Credit Returns',
        customerType: 'STAFF',
        staffUserId: (await k.newStaff()).id,
        creditAllowed: true,
      },
    });
    const m = await k.medicine();
    await k.receive(m.id, supplier, { enteredQuantity: 5 });
    const s = await sell(k.t.pharmacist, {
      customer: { id: staff.id },
      lines: [{ medicineId: m.id, unit: 'STRIP', quantity: 2 }],
      payments: cash(5_000),
    });
    expect(s.body).toMatchObject({ totalPaise: 20_000, paidPaise: 5_000, duePaise: 15_000 });
    const line = [{ lineNo: 1, unit: 'STRIP', quantity: 1 }];
    const withRefund = await giveBack(k.t.pharmacist, s.body.id, {
      lines: line,
      refunds: refundCash(1),
    });
    expect([withRefund.status, withRefund.body.reason, withRefund.body.refundPaise]).toEqual([
      400,
      'REFUND_MISMATCH',
      0,
    ]);
    const first = await giveBack(k.t.pharmacist, s.body.id, { lines: line });
    expect(first.body).toMatchObject({
      totalPaise: 10_000,
      refundPaise: 0,
      dueReductionPaise: 10_000,
    });
    const mid = await k.http().get(`/pharmacy/sales/${s.body.id}`).set(k.as(k.t.pharmacist));
    expect(mid.body).toMatchObject({ duePaise: 5_000, paymentStatus: 'PART_PAID' });
    // the second strip is worth 100.00 but only 50.00 is still owed: 50.00 goes back to the customer
    const second = await giveBack(k.t.pharmacist, s.body.id, {
      lines: line,
      refunds: refundCash(5_000),
    });
    expect(second.body).toMatchObject({
      totalPaise: 10_000,
      refundPaise: 5_000,
      dueReductionPaise: 5_000,
    });
    const end = await k.owner.pharmacySale.findFirstOrThrow({ where: { id: s.body.id } });
    expect(end).toMatchObject({
      reversedPaise: 20_000,
      paidPaise: 5_000,
      refundedPaise: 5_000,
      paymentStatus: 'PAID',
    });
    expect(
      (await k.http().get(`/pharmacy/customers/${staff.id}`).set(k.as(k.t.admin))).body
        .outstandingPaise,
    ).toBe(0);
  });

  it('two returns of the last strip at the same moment: one is taken, the other refused', async () => {
    const { sale } = await made(1);
    const body = {
      lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
      refunds: refundCash(10_000),
    };
    const [a, b] = await Promise.all([
      giveBack(k.t.pharmacist, sale.id, body),
      giveBack(k.t.admin, sale.id, body),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(
      (await k.owner.pharmacySale.findFirstOrThrow({ where: { id: sale.id } })).refundedPaise,
    ).toBe(10_000);
  });

  it('the same key sends back the same credit note and moves nothing twice; a different basket under that key is refused', async () => {
    const { batch, sale } = await made(3);
    const idem = key();
    const body = {
      lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
      refunds: refundCash(10_000),
    };
    const a = await giveBack(k.t.pharmacist, sale.id, body, idem);
    const b = await giveBack(k.t.pharmacist, sale.id, body, idem);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(b.body).toMatchObject({ id: a.body.id, replay: true });
    expect(await onHand(batch.id)).toBe(100 - 30 + 10);
    const other = await giveBack(
      k.t.pharmacist,
      sale.id,
      { lines: [{ lineNo: 1, unit: 'STRIP', quantity: 2 }], refunds: refundCash(20_000) },
      idem,
    );
    expect([other.status, other.body.reason]).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
    expect((await giveBack(k.t.pharmacist, sale.id, body, null)).status).toBe(400);
  });

  it('a day limit, when set, refuses a late return; no limit by default', async () => {
    const { sale } = await made(2);
    k.clock.set(new Date('2027-06-01T10:00:00Z'));
    const line = [{ lineNo: 1, unit: 'STRIP', quantity: 1 }];
    expect(
      (await giveBack(k.t.pharmacist, sale.id, { lines: line, refunds: refundCash(10_000) }))
        .status,
    ).toBe(201);
    await k
      .http()
      .put('/pharmacy/billing-settings')
      .set(k.as(k.t.admin))
      .send({ returnMaxDays: 30 });
    const late = await giveBack(k.t.pharmacist, sale.id, {
      lines: line,
      refunds: refundCash(10_000),
    });
    expect([late.status, late.body.reason, late.body.maxDays]).toEqual([
      409,
      'RETURN_WINDOW_PASSED',
      30,
    ]);
  });

  it('with the approval setting on, only an approver completes a return (and is recorded as the approver)', async () => {
    const { sale } = await made(3);
    await k
      .http()
      .put('/pharmacy/billing-settings')
      .set(k.as(k.t.admin))
      .send({ returnNeedsApproval: true });
    const body = {
      lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
      refunds: refundCash(10_000),
    };
    const denied = await giveBack(k.t.pharmacist, sale.id, body);
    expect([denied.status, denied.body.reason]).toEqual([403, 'RETURN_NEEDS_APPROVAL']);
    const ok = await giveBack(k.t.admin, sale.id, body);
    expect(ok.status).toBe(201);
    const row = await k.owner.pharmacyReturn.findFirstOrThrow({ where: { id: ok.body.id } });
    expect(row.approvedBy).toBe(row.createdBy);
    expect(await k.owner.pharmacyReturn.count({ where: { saleId: sale.id } })).toBe(1);
  });

  describe('who may return and read', () => {
    it('needs pharmacy.returns.create; outsiders, other branches and other hospitals cannot touch the bill', async () => {
      const { sale } = await made(2);
      const body = {
        lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
        refunds: refundCash(10_000),
      };
      const limited = await k.limitedSeller();
      for (const token of [k.t.receptionist, k.t.nobody, limited]) {
        expect({ s: (await giveBack(token, sale.id, body)).status }).toEqual({ s: 403 });
      }
      expect((await giveBack(k.t.adminEast, sale.id, body)).status).toBe(404);
      expect((await giveBack(k.t.adminB, sale.id, body)).status).toBe(404);
      expect((await k.http().post(`/pharmacy/sales/${sale.id}/returns`).send(body)).status).toBe(
        401,
      );
      expect(await k.owner.pharmacyReturn.count({ where: { saleId: sale.id } })).toBe(0);
    });

    it('the credit note can be listed, opened and printed; a pharmacist sees only their own returns', async () => {
      const { sale } = await made(2);
      const r = await giveBack(k.t.pharmacist, sale.id, {
        lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
        refunds: refundCash(10_000),
      });
      const mine = await k.http().get(`/pharmacy/returns/${r.body.id}`).set(k.as(k.t.pharmacist));
      expect(mine.body.creditNoteNumber).toBe(r.body.creditNoteNumber);
      const print = await k
        .http()
        .get(`/pharmacy/returns/${r.body.id}/print-data`)
        .set(k.as(k.t.pharmacist));
      expect(print.body).toMatchObject({
        creditNoteNumber: r.body.creditNoteNumber,
        saleNumber: sale.saleNumber,
        header: { legalName: 'Shree Medicals', gstin: '29ABCDE1234F1Z5' },
      });
      const adminMade = await giveBack(k.t.admin, sale.id, {
        lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
        refunds: refundCash(10_000),
      });
      expect(
        (await k.http().get(`/pharmacy/returns/${adminMade.body.id}`).set(k.as(k.t.pharmacist)))
          .status,
      ).toBe(404);
      expect(
        (await k.http().get(`/pharmacy/returns/${adminMade.body.id}`).set(k.as(k.t.admin))).status,
      ).toBe(200);
      expect((await k.http().get('/pharmacy/returns').set(k.as(k.t.pharmacist))).status).toBe(403);
      const list = await k
        .http()
        .get('/pharmacy/returns')
        .set(k.as(k.t.admin))
        .query({ q: r.body.creditNoteNumber });
      expect(list.body.items.map((x: { id: string }) => x.id)).toEqual([r.body.id]);
      expect(
        (await k.http().get(`/pharmacy/returns/${r.body.id}`).set(k.as(k.t.adminB))).status,
      ).toBe(404);
      expect((await k.http().get('/pharmacy/returns').set(k.as(k.t.adminB))).body.total).toBe(0);
    });
  });

  it('even the owner cannot edit or delete a return, its lines or its refunds', async () => {
    const { sale } = await made(1);
    const r = await giveBack(k.t.pharmacist, sale.id, {
      lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
      refunds: refundCash(10_000),
    });
    const id = r.body.id as string;
    for (const sql of [
      `UPDATE pharmacy_returns SET total_paise = 1 WHERE id = '${id}'`,
      `DELETE FROM pharmacy_returns WHERE id = '${id}'`,
      `UPDATE pharmacy_return_lines SET amount_paise = 1 WHERE return_id = '${id}'`,
      `DELETE FROM pharmacy_return_lines WHERE return_id = '${id}'`,
      `UPDATE pharmacy_return_refunds SET amount_paise = 1 WHERE return_id = '${id}'`,
      `DELETE FROM pharmacy_return_refunds WHERE return_id = '${id}'`,
    ]) {
      await expect(k.owner.$executeRawUnsafe(sql)).rejects.toThrow();
    }
  });
});
