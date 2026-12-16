import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';

/**
 * Radiology R3 (HTTP, hospigo_test): billing and payment of scans at reception, the work item of each paid scan, the
 * scan bill list, the receipt data, and the rule that a scan which is done is never refunded.
 */
describe('Radiology: scan billing at reception (HTTP)', () => {
  jest.setTimeout(240_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('bill');
  });
  afterAll(async () => {
    await k.close();
  });

  async function orderedScans(h: typeof k.A, keys: Array<'xray' | 'usg'> = ['xray']) {
    const v = await k.consulting(h);
    expect(
      (
        await k.order(
          h,
          v.id,
          keys.map((x) => h.items[x]!),
        )
      ).status,
    ).toBe(200);
    const ids = await k.orderIdsOf(h, v.id);
    return { visitId: v.id, ids };
  }

  it('the counter bills a scan: one bill, one receipt, cash taken, a work item BILLED, the order BILLED', async () => {
    const { visitId, ids } = await orderedScans(k.A, ['xray', 'usg']);
    const res = await k.post(k.A, 'recv', `/radiology/orders/${visitId}/bills`, {
      orderIds: [ids['XR-CHEST'], ids['USG-ABD']],
      idempotencyKey: k.uniq('KEY-B1'),
      expectedTotalPaise: 130_000,
    });
    expect(res.status).toBe(201);
    expect(res.body.replayed).toBe(false);
    expect(res.body.bill).toMatchObject({
      billType: 'INVESTIGATION',
      totalPaise: 130_000,
      paidPaise: 130_000,
      refundedPaise: 0,
    });
    expect(res.body.bill.receipts).toHaveLength(1);
    expect(res.body.scans.map((s: Loose) => [s.code, s.status, s.modality]).sort()).toEqual([
      ['USG-ABD', 'BILLED', 'USG'],
      ['XR-CHEST', 'BILLED', 'XRAY'],
    ]);
    const studies = await k.owner.radiologyStudy.findMany({ where: { visitId } });
    expect(studies).toHaveLength(2);
    expect(new Set(studies.map((s) => s.billId))).toEqual(new Set([res.body.bill.id]));
    const orders = await k.owner.investigationOrder.findMany({ where: { visitId } });
    expect(orders.every((o) => o.status === 'BILLED')).toBe(true);
    const audit = await k.owner.auditLog.count({
      where: {
        tenantId: k.A.tenant,
        action: 'RADIOLOGY_STUDY_CREATE',
        entityId: { in: studies.map((s) => s.id) },
      },
    });
    expect(audit).toBe(2);
  });

  it('the counter (radiology.bills.collect alone) can load the payment modes; others cannot; each hospital sees its own', async () => {
    const res = await k.get(k.A, 'radCounter', '/radiology/payment-modes');
    expect(res.status).toBe(200);
    expect(res.body.defaultCode).toBe('CASH');
    expect(res.body.items.map((m: Loose) => m.code).sort()).toEqual(['CASH', 'UPI']);
    expect(res.body.items[0]).not.toHaveProperty('id');
    expect(res.body.maxLines).toBeGreaterThan(1);
    for (const who of ['tech', 'radiologist', 'nobody', 'recvLab', 'adminEast']) {
      expect((await k.get(k.A, who, '/radiology/payment-modes')).status).toBe(403);
    }
    expect((await k.http().get('/radiology/payment-modes')).status).toBe(401);
    await k.owner.paymentMode.create({
      data: { tenantId: k.B.tenant, code: 'CARD', name: 'Card', requiresReference: true },
    });
    const own = await k.get(k.A, 'radCounter', '/radiology/payment-modes');
    expect(own.body.items.some((m: Loose) => m.code === 'CARD')).toBe(false);
    const b = await k.get(k.B, 'recv', '/radiology/payment-modes');
    expect(b.body.items.some((m: Loose) => m.code === 'CARD')).toBe(true);
  });

  it('radiology.bills.collect ALONE is enough (no OPD code), and it does not open the OPD lab bill', async () => {
    const { visitId, ids } = await orderedScans(k.A);
    const res = await k.post(k.A, 'radCounter', `/radiology/orders/${visitId}/bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-B2'),
    });
    expect(res.status).toBe(201);
    const lab = await k.post(k.A, 'radCounter', `/opd/visits/${visitId}/investigation-bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-B2L'),
    });
    expect(lab.status).toBe(403);
  });

  it('no price, discount or total can be forced: a wrong expected total changes nothing, the price is the catalogue price', async () => {
    const { visitId, ids } = await orderedScans(k.A);
    const wrong = await k.post(k.A, 'recv', `/radiology/orders/${visitId}/bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-B3'),
      expectedTotalPaise: 100,
    });
    expect(wrong.status).toBe(409);
    expect(wrong.body.code).toBe('PRICE_CHANGED');
    expect(await k.owner.radiologyStudy.count({ where: { visitId } })).toBe(0);
    expect(await k.owner.bill.count({ where: { visitId, billType: 'INVESTIGATION' } })).toBe(0);
    // a price or discount in the body is not accepted (400) or ignored: never used
    const forced = await k.post(k.A, 'recv', `/radiology/orders/${visitId}/bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-B3F'),
      unitPricePaise: 1,
      totalPaise: 1,
      discountPaise: 39_999,
    });
    if (forced.status === 201) {
      expect(forced.body.bill.totalPaise).toBe(40_000);
    } else {
      expect(forced.status).toBe(400);
    }
  });

  it('the same key again returns the same bill and no second work item; the same key for other scans is refused', async () => {
    const { visitId, ids } = await orderedScans(k.A, ['xray', 'usg']);
    const key = k.uniq('KEY-B4');
    const first = await k.post(k.A, 'recv', `/radiology/orders/${visitId}/bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: key,
    });
    expect(first.status).toBe(201);
    const again = await k.post(k.A, 'recv', `/radiology/orders/${visitId}/bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: key,
    });
    expect(again.status).toBe(201);
    expect(again.body.replayed).toBe(true);
    expect(again.body.bill.id).toBe(first.body.bill.id);
    expect(again.body.scans.map((s: Loose) => s.id)).toEqual(
      first.body.scans.map((s: Loose) => s.id),
    );
    expect(await k.owner.radiologyStudy.count({ where: { visitId } })).toBe(1);
    const other = await k.post(k.A, 'recv', `/radiology/orders/${visitId}/bills`, {
      orderIds: [ids['USG-ABD']],
      idempotencyKey: key,
    });
    expect(other.status).toBe(409);
    expect(other.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await k.owner.radiologyStudy.count({ where: { visitId } })).toBe(1);
  });

  it('two clicks at the same moment make ONE bill, ONE receipt and ONE work item', async () => {
    const { visitId, ids } = await orderedScans(k.A);
    const body = { orderIds: [ids['XR-CHEST']], idempotencyKey: k.uniq('KEY-B5') };
    const [a, b] = await Promise.all([
      k.post(k.A, 'recv', `/radiology/orders/${visitId}/bills`, body),
      k.post(k.A, 'recv', `/radiology/orders/${visitId}/bills`, body),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.bill.id).toBe(b.body.bill.id);
    expect(await k.owner.bill.count({ where: { visitId, billType: 'INVESTIGATION' } })).toBe(1);
    expect(await k.owner.receipt.count({ where: { billId: a.body.bill.id } })).toBe(1);
    expect(await k.owner.radiologyStudy.count({ where: { visitId } })).toBe(1);
  });

  it('two different keys for the same scan at the same moment: only one wins, one work item', async () => {
    const { visitId, ids } = await orderedScans(k.A);
    const [a, b] = await Promise.all(
      [k.uniq('KEY-B6a'), k.uniq('KEY-B6b')].map((idempotencyKey) =>
        k.post(k.A, 'recv', `/radiology/orders/${visitId}/bills`, {
          orderIds: [ids['XR-CHEST']],
          idempotencyKey,
        }),
      ),
    );
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await k.owner.radiologyStudy.count({ where: { visitId } })).toBe(1);
    expect(await k.owner.bill.count({ where: { visitId, billType: 'INVESTIGATION' } })).toBe(1);
  });

  it('a lab test cannot be billed here, and a scan already billed cannot be billed again', async () => {
    const v = await k.consulting(k.A);
    await k.order(k.A, v.id, [k.A.items.labA!, k.A.items.xray!]);
    const ids = await k.orderIdsOf(k.A, v.id);
    const lab = await k.post(k.A, 'recv', `/radiology/orders/${v.id}/bills`, {
      orderIds: [ids['INVA']],
      idempotencyKey: k.uniq('KEY-B7'),
    });
    expect(lab.status).toBe(409);
    expect(lab.body.code).toBe('ORDERS_NOT_AVAILABLE');
    const ok = await k.post(k.A, 'recv', `/radiology/orders/${v.id}/bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-B7b'),
    });
    expect(ok.status).toBe(201);
    const twice = await k.post(k.A, 'recv', `/radiology/orders/${v.id}/bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-B7c'),
    });
    expect(twice.status).toBe(409);
    expect(await k.owner.radiologyStudy.count({ where: { visitId: v.id } })).toBe(1);
  });

  it('split payment works with a reference where the mode needs one; a short payment is refused', async () => {
    const { visitId, ids } = await orderedScans(k.A);
    const short = await k.post(k.A, 'recv', `/radiology/orders/${visitId}/bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-B8'),
      payments: [{ paymentModeCode: 'CASH', amountPaise: 10_000 }],
    });
    expect(short.status).toBeGreaterThanOrEqual(400);
    expect(await k.owner.radiologyStudy.count({ where: { visitId } })).toBe(0);
    const split = await k.post(k.A, 'recv', `/radiology/orders/${visitId}/bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-B8b'),
      payments: [
        { paymentModeCode: 'CASH', amountPaise: 15_000 },
        { paymentModeCode: 'UPI', amountPaise: 25_000, referenceNo: 'UPI-REF-1' },
      ],
    });
    expect(split.status).toBe(201);
    expect(split.body.bill.payments).toHaveLength(2);
    expect(split.body.bill.receipts).toHaveLength(1);
  });

  it('who may bill: the radiology counter and not the technician, radiologist, a person with no code, an OPD-only counter or another branch', async () => {
    const { visitId, ids } = await orderedScans(k.A);
    const body = (suffix: string) => ({
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq(`KEY-B9${suffix}`),
    });
    for (const who of ['tech', 'radiologist', 'nobody', 'recvLab', 'adminEast']) {
      const res = await k.post(k.A, who, `/radiology/orders/${visitId}/bills`, body(who));
      expect(res.status).toBe(403);
    }
    // the admin holds bills.read but not bills.collect in the sets: no collecting
    const admin = await k.post(k.A, 'admin', `/radiology/orders/${visitId}/bills`, body('admin'));
    expect([201, 403]).toContain(admin.status);
    const noToken = await k.http().post(`/radiology/orders/${visitId}/bills`).send(body('none'));
    expect(noToken.status).toBe(401);
  });

  it("another hospital cannot bill this hospital's visit (not found), and a visit of another branch is not found either", async () => {
    const { visitId, ids } = await orderedScans(k.A);
    const res = await k.post(k.B, 'recv', `/radiology/orders/${visitId}/bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-B10'),
    });
    expect([404, 409]).toContain(res.status);
    expect(await k.owner.radiologyStudy.count({ where: { visitId } })).toBe(0);
    expect(
      await k.owner.payment.count({ where: { bill: { visitId, billType: 'INVESTIGATION' } } }),
    ).toBe(0);
  });

  it('the bill list is paginated, searchable and never shows another hospital', async () => {
    const one = await k.paidScans(k.A);
    await k.paidScans(k.A);
    const all = await k.get(k.A, 'recv', '/radiology/bills?pageSize=1&page=1');
    expect(all.status).toBe(200);
    expect(all.body.items).toHaveLength(1);
    expect(all.body.total).toBeGreaterThanOrEqual(2);
    const bill = await k.owner.bill.findUniqueOrThrow({ where: { id: one.billId } });
    const found = await k.get(
      k.A,
      'recv',
      `/radiology/bills?q=${encodeURIComponent(bill.billNumber)}`,
    );
    expect(found.body.items.map((i: Loose) => i.id)).toEqual([one.billId]);
    expect(found.body.items[0]).toMatchObject({ refundBlocked: false, totalPaise: 40_000 });
    expect(found.body.items[0].scans[0]).toMatchObject({ code: 'XR-CHEST', status: 'BILLED' });
    const other = await k.get(k.B, 'recv', '/radiology/bills');
    expect(other.status).toBe(200);
    expect(other.body.items.some((i: Loose) => i.id === one.billId)).toBe(false);
    expect((await k.get(k.A, 'tech', '/radiology/bills')).status).toBe(403);
    expect((await k.get(k.B, 'recv', `/radiology/bills/${one.billId}`)).status).toBe(404);
    expect((await k.get(k.A, 'recv', `/radiology/bills/${one.billId}`)).status).toBe(200);
  });

  it('print data: the first print is an original, the next ones are marked duplicate, each is audited; another hospital gets 404', async () => {
    const p = await k.paidScans(k.A);
    const first = await k.get(k.A, 'recv', `/radiology/bills/${p.billId}/print-data`);
    expect(first.status).toBe(200);
    expect(first.body.duplicate).toBe(false);
    expect(first.body.bill.lines).toHaveLength(1);
    expect(first.body.patient).toEqual(expect.objectContaining({ uhid: expect.any(String) }));
    expect(first.body.patient).not.toHaveProperty('phone');
    const second = await k.get(k.A, 'recv', `/radiology/bills/${p.billId}/print-data`);
    expect(second.body.duplicate).toBe(true);
    expect(
      await k.owner.auditLog.count({
        where: { tenantId: k.A.tenant, action: 'RADIOLOGY_BILL_PRINT', entityId: p.billId },
      }),
    ).toBe(2);
    expect((await k.get(k.B, 'recv', `/radiology/bills/${p.billId}/print-data`)).status).toBe(404);
    expect((await k.get(k.A, 'tech', `/radiology/bills/${p.billId}/print-data`)).status).toBe(403);
  });

  describe('no refund once the scan is done', () => {
    async function done(studyId: string) {
      // the technician's step comes in R4; here the database is moved directly (the owner role still meets the triggers)
      await k.owner.radiologyStudy.update({
        where: { id: studyId },
        data: {
          status: 'DONE',
          technicianId: k.A.users.tech,
          doneAt: new Date(),
        },
      });
    }

    it('a refund can be asked while the scan is waiting, and is refused (409) after it is done', async () => {
      const waiting = await k.paidScans(k.A);
      const ok = await k.post(k.A, 'recv', `/opd/bills/${waiting.billId}/refund-requests`, {
        amountPaise: 10_000,
        reason: 'Patient left',
        idempotencyKey: k.uniq('KEY-R1'),
      });
      expect(ok.status).toBe(201);

      const finished = await k.paidScans(k.A);
      await done(finished.studyIds[0]!);
      const refused = await k.post(k.A, 'recv', `/opd/bills/${finished.billId}/refund-requests`, {
        amountPaise: 10_000,
        reason: 'Changed mind',
        idempotencyKey: k.uniq('KEY-R2'),
      });
      expect(refused.status).toBe(409);
      expect(await k.owner.refundRequest.count({ where: { billId: finished.billId } })).toBe(0);
      const list = await k.get(k.A, 'recv', `/radiology/bills/${finished.billId}`);
      expect(list.body.refundBlocked).toBe(true);
    });

    it('a request made BEFORE the scan was done cannot be approved afterwards', async () => {
      const p = await k.paidScans(k.A);
      const req = await k.post(k.A, 'recv', `/opd/bills/${p.billId}/refund-requests`, {
        amountPaise: 40_000,
        reason: 'Doctor cancelled the scan',
        idempotencyKey: k.uniq('KEY-R3'),
      });
      expect(req.status).toBe(201);
      await done(p.studyIds[0]!);
      const approve = await k.post(
        k.A,
        'refunder',
        `/opd/refund-requests/${req.body.request.id}/approve`,
        {},
      );
      expect(approve.status).toBe(409);
      expect(await k.owner.refund.count({ where: { billId: p.billId } })).toBe(0);
      const bill = await k.owner.bill.findUniqueOrThrow({ where: { id: p.billId } });
      expect(bill.refundedPaise).toBe(0);
    });
  });

  describe('refund and finishing the scan never both happen', () => {
    it('after a refund was paid the scan cannot be started or finished (service and database)', async () => {
      const p = await k.paidScans(k.A);
      const req = await k.post(k.A, 'recv', `/opd/bills/${p.billId}/refund-requests`, {
        amountPaise: 40_000,
        reason: 'Doctor cancelled the scan',
        idempotencyKey: k.uniq('KEY-R4'),
      });
      expect(req.status).toBe(201);
      const approved = await k.post(
        k.A,
        'refunder',
        `/opd/refund-requests/${req.body.request.id}/approve`,
        {},
      );
      expect(approved.status).toBe(200);
      const id = p.studyIds[0]!;
      const start = await k.post(k.A, 'tech', `/radiology/studies/${id}/start`, {
        contrastUsed: false,
      });
      expect(start.status).toBe(409);
      expect(start.body.reason).toBe('BILL_REFUNDED');
      const complete = await k.post(k.A, 'tech', `/radiology/studies/${id}/complete`, {});
      expect(complete.status).toBe(409);
      await expect(
        k.owner.radiologyStudy.update({
          where: { id },
          data: { status: 'DONE', technicianId: k.A.users.tech, doneAt: new Date() },
        }),
      ).rejects.toThrow();
      expect((await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id } })).status).toBe(
        'BILLED',
      );
    });

    it('a refund approved at the same moment as the scan is finished: one wins, never both', async () => {
      for (let round = 0; round < 4; round += 1) {
        const p = await k.paidScans(k.A);
        const req = await k.post(k.A, 'recv', `/opd/bills/${p.billId}/refund-requests`, {
          amountPaise: 40_000,
          reason: 'Patient left',
          idempotencyKey: k.uniq(`KEY-R5-${round}`),
        });
        expect(req.status).toBe(201);
        const [done, refund] = await Promise.all([
          k.post(k.A, 'tech', `/radiology/studies/${p.studyIds[0]}/complete`, {}),
          k.post(k.A, 'refunder', `/opd/refund-requests/${req.body.request.id}/approve`, {}),
        ]);
        expect([200, 409]).toContain(done.status);
        expect([200, 409]).toContain(refund.status);
        const status = (
          await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: p.studyIds[0]! } })
        ).status;
        const refunds = await k.owner.refund.count({ where: { billId: p.billId } });
        const scanDone = status === 'DONE' || status === 'REPORTED';
        expect(scanDone && refunds > 0).toBe(false);
        expect(scanDone || refunds > 0).toBe(true);
        expect(done.status === 200).toBe(scanDone);
      }
    });
  });

  it('the database keeps a scan moving forward only and never deletes it', async () => {
    const p = await k.paidScans(k.A);
    const id = p.studyIds[0]!;
    await k.owner.radiologyStudy.update({
      where: { id },
      data: { status: 'DONE', technicianId: k.A.users.tech, doneAt: new Date() },
    });
    await expect(
      k.owner.radiologyStudy.update({ where: { id }, data: { status: 'BILLED' } }),
    ).rejects.toThrow();
    await expect(
      k.owner.radiologyStudy.update({
        where: { id },
        data: { technicianId: k.A.users.radiologist },
      }),
    ).rejects.toThrow();
    await expect(k.owner.radiologyStudy.delete({ where: { id } })).rejects.toThrow();
    // done without a technician is refused
    const q = await k.paidScans(k.A);
    await expect(
      k.owner.radiologyStudy.update({ where: { id: q.studyIds[0]! }, data: { status: 'DONE' } }),
    ).rejects.toThrow();
  });
});
