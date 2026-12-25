import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';

/**
 * The Investigations page (HTTP, hospigo_test): lab tests and scans in ONE list, ONE bill and ONE receipt for both, the
 * receipts search, and the printed bill data. A bill of lab tests only stays exactly the OPD bill.
 */
describe('Investigations: lab tests and scans together (HTTP)', () => {
  jest.setTimeout(240_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('hub');
  });
  afterAll(async () => {
    await k.close();
  });

  /** A visit in consultation with a lab test and a scan ordered. */
  async function mixedVisit(h: typeof k.A = k.A) {
    const v = await k.consulting(h);
    expect((await k.order(h, v.id, [h.items.labA!, h.items.xray!])).status).toBe(200);
    return { visitId: v.id, ids: await k.orderIdsOf(h, v.id) };
  }

  it('the pending list shows lab tests and scans together, each tagged; a person without the scan code sees the lab only', async () => {
    const { visitId } = await mixedVisit();
    const res = await k.get(k.A, 'recv', '/radiology/investigations/pending');
    expect(res.status).toBe(200);
    const visit = res.body.items.find((i: Loose) => i.visitId === visitId);
    expect(visit.orders.map((o: Loose) => [o.code, o.category]).sort()).toEqual([
      ['INVA', 'LAB'],
      ['XR-CHEST', 'RADIOLOGY'],
    ]);
    expect(visit.totalPaise).toBe(70_000);
    const lab = await k.get(k.A, 'recvLab', '/radiology/investigations/pending');
    const labVisit = lab.body.items.find((i: Loose) => i.visitId === visitId);
    expect(labVisit.orders.map((o: Loose) => o.code)).toEqual(['INVA']);
    expect((await k.get(k.A, 'radCounter', '/radiology/investigations/pending')).status).toBe(403);
    expect((await k.get(k.A, 'nobody', '/radiology/investigations/pending')).status).toBe(403);
    expect((await k.http().get('/radiology/investigations/pending')).status).toBe(401);
  });

  it('a hospital without Radiology gets the old lab list: every test, no category', async () => {
    const v = await k.consulting(k.C);
    expect((await k.order(k.C, v.id, [k.C.items.labA!])).status).toBe(200);
    const res = await k.get(k.C, 'recv', '/radiology/investigations/pending');
    expect(res.status).toBe(200);
    const row = res.body.items.find((i: Loose) => i.visitId === v.id);
    expect(row.orders[0]).not.toHaveProperty('category');
  });

  it('ONE bill and ONE receipt for a lab test and a scan; only the scan gets a work item', async () => {
    const { visitId, ids } = await mixedVisit();
    const res = await k.post(k.A, 'recv', `/radiology/investigations/${visitId}/bills`, {
      orderIds: [ids.INVA, ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-H1'),
      expectedTotalPaise: 70_000,
    });
    expect(res.status).toBe(201);
    expect(res.body.bill).toMatchObject({
      billType: 'INVESTIGATION',
      totalPaise: 70_000,
      paidPaise: 70_000,
    });
    expect(res.body.bill.receipts).toHaveLength(1);
    expect(res.body.bill.lines).toHaveLength(2);
    expect(res.body.scans.map((s: Loose) => [s.code, s.status])).toEqual([['XR-CHEST', 'BILLED']]);
    expect(await k.owner.radiologyStudy.count({ where: { visitId } })).toBe(1);
    const orders = await k.owner.investigationOrder.findMany({ where: { visitId } });
    expect(orders.every((o) => o.status === 'BILLED')).toBe(true);
  });

  it('the same key sent again returns the same bill and does not bill or create a work item twice', async () => {
    const { visitId, ids } = await mixedVisit();
    const key = k.uniq('KEY-H2');
    const body = { orderIds: [ids.INVA, ids['XR-CHEST']], idempotencyKey: key };
    const first = await k.post(k.A, 'recv', `/radiology/investigations/${visitId}/bills`, body);
    expect(first.status).toBe(201);
    const second = await k.post(k.A, 'recv', `/radiology/investigations/${visitId}/bills`, body);
    expect(second.status).toBe(201);
    expect(second.body.replayed).toBe(true);
    expect(second.body.bill.id).toBe(first.body.bill.id);
    expect(await k.owner.bill.count({ where: { visitId, billType: 'INVESTIGATION' } })).toBe(1);
    expect(await k.owner.radiologyStudy.count({ where: { visitId } })).toBe(1);
  });

  it('a person without the scan billing code cannot bill a bill that carries a scan; nothing is billed', async () => {
    const { visitId, ids } = await mixedVisit();
    const res = await k.post(k.A, 'recvLab', `/radiology/investigations/${visitId}/bills`, {
      orderIds: [ids.INVA, ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-H3'),
    });
    expect(res.status).toBe(403);
    expect(await k.owner.bill.count({ where: { visitId, billType: 'INVESTIGATION' } })).toBe(0);
    expect(await k.owner.radiologyStudy.count({ where: { visitId } })).toBe(0);
    // the same person bills the lab test alone, as OPD always did
    const lab = await k.post(k.A, 'recvLab', `/radiology/investigations/${visitId}/bills`, {
      orderIds: [ids.INVA],
      idempotencyKey: k.uniq('KEY-H3B'),
    });
    expect(lab.status).toBe(201);
    expect(lab.body.scans).toEqual([]);
    expect(await k.owner.radiologyStudy.count({ where: { visitId } })).toBe(0);
  });

  it('not taken without a bill: a scan order needs the right to see scan orders while Radiology is on', async () => {
    const { visitId, ids } = await mixedVisit();
    const notTaken = (h: typeof k.A, who: string, visit: string, orderIds: string[]) =>
      k.post(h, who, `/opd/visits/${visit}/investigations/not-taken`, {
        notTaken: orderIds.map((orderId) => ({ orderId, reason: 'Done elsewhere' })),
      });
    const statuses = async (visit: string) =>
      Object.fromEntries(
        (
          await k.owner.investigationOrder.findMany({
            where: { visitId: visit },
            select: { codeSnapshot: true, status: true },
          })
        ).map((o) => [o.codeSnapshot, o.status]),
      );

    // without the scan code: not the scan alone, and not the scan slipped in beside the lab test
    for (const orderIds of [[ids['XR-CHEST']!], [ids.INVA!, ids['XR-CHEST']!]]) {
      const refused = await notTaken(k.A, 'recvLab', visitId, orderIds);
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe('ORDERS_NOT_AVAILABLE');
    }
    expect(await statuses(visitId)).toEqual({ INVA: 'ORDERED', 'XR-CHEST': 'ORDERED' });
    // the lab test stays open to that person, the scan to a person who sees scans
    expect((await notTaken(k.A, 'recvLab', visitId, [ids.INVA!])).status).toBe(200);
    expect((await notTaken(k.A, 'recv', visitId, [ids['XR-CHEST']!])).status).toBe(200);
    expect(await statuses(visitId)).toEqual({ INVA: 'NOT_TAKEN', 'XR-CHEST': 'NOT_TAKEN' });

    // without Radiology a scan is a test like any other
    const v = await k.consulting(k.C);
    expect((await k.order(k.C, v.id, [k.C.items.xray!])).status).toBe(200);
    const own = await k.orderIdsOf(k.C, v.id);
    expect((await notTaken(k.C, 'recvLab', v.id, [own['XR-CHEST']!])).status).toBe(200);
  });

  it('not taken needs the scan collecting right, without a bill and on the combined bill alike', async () => {
    const { visitId, ids } = await mixedVisit();
    const scan = ids['XR-CHEST']!;
    const declineOf = (orderId: string) => ({ orderId, reason: 'Done elsewhere' });
    const notTaken = (who: string, orderIds: string[]) =>
      k.post(k.A, who, `/opd/visits/${visitId}/investigations/not-taken`, {
        notTaken: orderIds.map(declineOf),
      });
    const combined = (who: string) =>
      k.post(k.A, who, `/radiology/investigations/${visitId}/bills`, {
        orderIds: [ids.INVA],
        notTaken: [declineOf(scan)],
        idempotencyKey: k.uniq('KEY-NT'),
      });
    const untouched = async () => {
      const orders = await k.owner.investigationOrder.findMany({ where: { visitId } });
      expect(orders.map((o) => o.status)).toEqual(['ORDERED', 'ORDERED']);
      expect(await k.owner.bill.count({ where: { visitId, billType: 'INVESTIGATION' } })).toBe(0);
    };

    for (const orderIds of [[scan], [ids.INVA!, scan]]) {
      const refused = await notTaken('recvSee', orderIds);
      expect(refused.status).toBe(403);
      expect(refused.body.reason).toBe('SCAN_BILLING_NOT_ALLOWED');
    }
    await untouched();
    // the older list on the combined bill: with or without the right to see the scan
    for (const who of ['recvSee', 'recvLab']) {
      expect((await combined(who)).status).toBe(403);
    }
    await untouched();
    // the lab test stays that counter's own decision
    expect((await notTaken('recvSee', [ids.INVA!])).status).toBe(200);
    expect((await notTaken('recv', [scan])).status).toBe(200);

    const other = await mixedVisit();
    const res = await k.post(k.A, 'recv', `/radiology/investigations/${other.visitId}/bills`, {
      orderIds: [other.ids.INVA],
      notTaken: [declineOf(other.ids['XR-CHEST']!)],
      idempotencyKey: k.uniq('KEY-NT'),
    });
    expect(res.status).toBe(201);
    expect(res.body.scans).toEqual([]);
  });

  it('the scan-only counter cannot use the Investigations bill (no OPD code); the scan bill route still works for it', async () => {
    const { visitId, ids } = await mixedVisit();
    const res = await k.post(k.A, 'radCounter', `/radiology/investigations/${visitId}/bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-H4'),
    });
    expect(res.status).toBe(403);
    const scanOnly = await k.post(k.A, 'radCounter', `/radiology/orders/${visitId}/bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-H4B'),
    });
    expect(scanOnly.status).toBe(201);
  });

  it('another hospital cannot bill or read this hospital’s visit', async () => {
    const { visitId, ids } = await mixedVisit();
    const res = await k.post(k.B, 'recv', `/radiology/investigations/${visitId}/bills`, {
      orderIds: [ids.INVA],
      idempotencyKey: k.uniq('KEY-H5'),
    });
    expect([404, 409]).toContain(res.status);
    expect(await k.owner.bill.count({ where: { visitId, billType: 'INVESTIGATION' } })).toBe(0);
  });

  it('receipts: search by bill number, receipt number, UHID and name; the scan-only counter sees only bills with a scan', async () => {
    const { visitId, ids } = await mixedVisit();
    const bill = await k.post(k.A, 'recv', `/radiology/investigations/${visitId}/bills`, {
      orderIds: [ids.INVA, ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-H6'),
    });
    const billNumber = bill.body.bill.billNumber as string;
    const receiptNumber = bill.body.bill.receipts[0].receiptNumber as string;
    const patient = await k.owner.opdVisit.findUniqueOrThrow({
      where: { id: visitId },
      include: { patient: true },
    });
    for (const q of [billNumber, receiptNumber, patient.patient.uhid, patient.patient.name]) {
      const res = await k.get(
        k.A,
        'recv',
        `/radiology/investigations/receipts?q=${encodeURIComponent(q)}`,
      );
      expect(res.status).toBe(200);
      const row = res.body.items.find((i: Loose) => i.id === bill.body.bill.id);
      expect(row).toBeDefined();
      expect(row.receiptNumbers).toEqual([receiptNumber]);
      expect(row.items).toHaveLength(2);
      expect(row.scans.map((s: Loose) => s.code)).toEqual(['XR-CHEST']);
    }
    // a lab-only bill: reception sees it, the scan-only counter does not
    const v2 = await mixedVisit();
    const labBill = await k.post(k.A, 'recvLab', `/radiology/investigations/${v2.visitId}/bills`, {
      orderIds: [v2.ids.INVA],
      idempotencyKey: k.uniq('KEY-H6B'),
    });
    const all = await k.get(k.A, 'recvLab', '/radiology/investigations/receipts');
    expect(all.body.items.some((i: Loose) => i.id === labBill.body.bill.id)).toBe(true);
    const scanOnly = await k.get(k.A, 'radCounter', '/radiology/investigations/receipts');
    expect(scanOnly.status).toBe(200);
    expect(scanOnly.body.items.some((i: Loose) => i.id === labBill.body.bill.id)).toBe(false);
    expect(scanOnly.body.items.some((i: Loose) => i.id === bill.body.bill.id)).toBe(true);
    expect((await k.get(k.A, 'nobody', '/radiology/investigations/receipts')).status).toBe(403);
    expect((await k.get(k.A, 'tech', '/radiology/investigations/receipts')).status).toBe(403);
    // the other hospital sees none of it
    const other = await k.get(k.B, 'recv', '/radiology/investigations/receipts');
    expect(other.body.items.some((i: Loose) => i.id === bill.body.bill.id)).toBe(false);
  });

  it('print data: the patient, the doctor, the lines and the payments; a later print is a duplicate; scans are listed', async () => {
    const { visitId, ids } = await mixedVisit();
    const bill = await k.post(k.A, 'recv', `/radiology/investigations/${visitId}/bills`, {
      orderIds: [ids.INVA, ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-H7'),
    });
    const path = `/radiology/investigations/bills/${bill.body.bill.id}/print-data`;
    const first = await k.get(k.A, 'recv', path);
    expect(first.status).toBe(200);
    expect(first.body.duplicate).toBe(false);
    expect(first.body.hasScans).toBe(true);
    expect(first.body.refundBlocked).toBe(false);
    expect(first.body.patient).toEqual(
      expect.objectContaining({ uhid: expect.any(String), name: expect.any(String) }),
    );
    expect(first.body.patient).toHaveProperty('ageYears');
    expect(first.body.doctorName).toEqual(expect.any(String));
    expect(first.body.branchName).toEqual(expect.any(String));
    expect(first.body.bill.lines).toHaveLength(2);
    expect(first.body.bill.payments).toHaveLength(1);
    const second = await k.get(k.A, 'recv', path);
    expect(second.body.duplicate).toBe(true);
    // not for the other hospital, not for a person without a bill-reading code
    expect((await k.get(k.B, 'recv', path)).status).toBe(404);
    expect((await k.get(k.A, 'nobody', path)).status).toBe(403);
  });

  it('a lab-only bill prints for reception but is not found for the scan-only counter', async () => {
    const v = await mixedVisit();
    const labBill = await k.post(k.A, 'recvLab', `/radiology/investigations/${v.visitId}/bills`, {
      orderIds: [v.ids.INVA],
      idempotencyKey: k.uniq('KEY-H8'),
    });
    const path = `/radiology/investigations/bills/${labBill.body.bill.id}/print-data`;
    const ok = await k.get(k.A, 'recvLab', path);
    expect(ok.status).toBe(200);
    expect(ok.body.hasScans).toBe(false);
    expect((await k.get(k.A, 'radCounter', path)).status).toBe(404);
  });
});
