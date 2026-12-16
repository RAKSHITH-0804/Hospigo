import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';

/**
 * Radiology R2 (HTTP, hospigo_test): a doctor orders a scan in the consultation, it appears on the Radiology
 * reception list and no longer on the lab list, and the lab bill leaves scans alone while Radiology is on.
 */
describe('Radiology: doctor orders a scan, reception list (HTTP)', () => {
  jest.setTimeout(180_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('ord');
  });
  afterAll(async () => {
    await k.close();
  });

  async function ordersOf(h: typeof k.A, visitId: string): Promise<Record<string, string>> {
    const res = await k.get(h, 'recv', `/opd/visits/${visitId}/investigations`);
    expect(res.status).toBe(200);
    return Object.fromEntries(res.body.orders.map((o: Loose) => [o.code, o.id]));
  }

  it('the doctor orders a lab test and two scans; the Radiology list shows the scans (with kind and price) and not the lab test', async () => {
    const v = await k.consulting(k.A);
    const saved = await k.order(k.A, v.id, [k.A.items.labA!, k.A.items.xray!, k.A.items.usg!]);
    expect(saved.status).toBe(200);
    expect(saved.body.orders).toHaveLength(3);

    const res = await k.get(k.A, 'recv', '/radiology/orders/pending');
    expect(res.status).toBe(200);
    const mine = res.body.items.find((i: Loose) => i.visitId === v.id);
    expect(mine).toBeDefined();
    expect(mine.orders.map((o: Loose) => o.code).sort()).toEqual(['USG-ABD', 'XR-CHEST']);
    expect(mine.orders.find((o: Loose) => o.code === 'XR-CHEST')).toMatchObject({
      pricePaise: 40_000,
      modality: 'XRAY',
    });
    expect(mine.totalPaise).toBe(130_000);
    expect(mine.patient).toEqual(
      expect.objectContaining({ uhid: expect.any(String), name: expect.any(String) }),
    );
    // the lab list (OPD) shows the lab test only, because Radiology is on for this branch
    const lab = await k.get(k.A, 'recvLab', '/opd/investigations/pending');
    const labMine = lab.body.items.find((i: Loose) => i.visitId === v.id);
    expect(labMine.orders.map((o: Loose) => o.code)).toEqual(['INVA']);
    expect(labMine.orders[0]).not.toHaveProperty('modality');
    expect(labMine.totalPaise).toBe(30_000);
  });

  it('a visit with only scans does not appear on the lab list at all', async () => {
    const v = await k.consulting(k.A);
    await k.order(k.A, v.id, [k.A.items.xray!]);
    const lab = await k.get(k.A, 'recvLab', '/opd/investigations/pending');
    expect(lab.body.items.some((i: Loose) => i.visitId === v.id)).toBe(false);
    const rad = await k.get(k.A, 'recv', '/radiology/orders/pending');
    expect(rad.body.items.some((i: Loose) => i.visitId === v.id)).toBe(true);
  });

  it('who may see the list: counter and admin yes; technician, radiologist, a person with no Radiology code and another branch no', async () => {
    expect((await k.get(k.A, 'admin', '/radiology/orders/pending')).status).toBe(200);
    expect((await k.get(k.A, 'tech', '/radiology/orders/pending')).status).toBe(403);
    expect((await k.get(k.A, 'radiologist', '/radiology/orders/pending')).status).toBe(403);
    expect((await k.get(k.A, 'nobody', '/radiology/orders/pending')).status).toBe(403);
    expect((await k.get(k.A, 'adminEast', '/radiology/orders/pending')).status).toBe(403);
    expect((await k.http().get('/radiology/orders/pending')).status).toBe(401);
  });

  it('another hospital never sees the scans of this one', async () => {
    const b = await k.get(k.B, 'recv', '/radiology/orders/pending');
    expect(b.status).toBe(200);
    expect(b.body.items).toEqual([]);
  });

  it('the lab bill refuses a scan order while Radiology is on, and still bills the lab test of the same visit', async () => {
    const v = await k.consulting(k.A);
    await k.order(k.A, v.id, [k.A.items.labA!, k.A.items.xray!]);
    const ids = await ordersOf(k.A, v.id);
    const scanTry = await k.post(k.A, 'recv', `/opd/visits/${v.id}/investigation-bills`, {
      orderIds: [ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-RS'),
    });
    expect(scanTry.status).toBe(409);
    expect(scanTry.body.code).toBe('ORDERS_NOT_AVAILABLE');
    // nothing was billed or paid
    expect(await k.owner.bill.count({ where: { visitId: v.id, billType: 'INVESTIGATION' } })).toBe(
      0,
    );
    const labTry = await k.post(k.A, 'recv', `/opd/visits/${v.id}/investigation-bills`, {
      orderIds: [ids['INVA']],
      idempotencyKey: k.uniq('KEY-RL'),
    });
    expect(labTry.status).toBe(201);
    // the scan is still waiting on the Radiology list
    const rad = await k.get(k.A, 'recv', '/radiology/orders/pending');
    expect(rad.body.items.some((i: Loose) => i.visitId === v.id)).toBe(true);
  });

  it('withCategory adds the category and kind to the test search and to a visit; without it the answers are exactly as before', async () => {
    const plain = await k.get(k.A, 'doc', '/opd/investigations/tests?q=x-ray');
    expect(plain.status).toBe(200);
    expect(plain.body.items.map((i: Loose) => Object.keys(i).sort())).toEqual([
      ['code', 'id', 'name'],
    ]);
    const withCat = await k.get(k.A, 'doc', '/opd/investigations/tests?q=x-ray&withCategory=true');
    expect(withCat.body.items[0]).toMatchObject({
      code: 'XR-CHEST',
      category: 'RADIOLOGY',
      modality: 'XRAY',
    });
    const scans = await k.get(k.A, 'doc', '/opd/investigations/tests?category=RADIOLOGY&limit=50');
    expect(scans.body.items.map((i: Loose) => i.code).sort()).toEqual(['USG-ABD', 'XR-CHEST']);
    const labs = await k.get(k.A, 'doc', '/opd/investigations/tests?category=LAB&limit=50');
    expect(labs.body.items.map((i: Loose) => i.code).sort()).toEqual(['INVA', 'INVB']);

    const v = await k.consulting(k.A);
    await k.order(k.A, v.id, [k.A.items.labB!, k.A.items.usg!]);
    const plainVisit = await k.get(k.A, 'recv', `/opd/visits/${v.id}/investigations`);
    for (const o of plainVisit.body.orders) {
      expect(o).not.toHaveProperty('category');
    }
    const catVisit = await k.get(
      k.A,
      'recv',
      `/opd/visits/${v.id}/investigations?withCategory=true`,
    );
    expect(
      Object.fromEntries(
        catVisit.body.orders.map((o: Loose) => [o.code, [o.category, o.modality]]),
      ),
    ).toEqual({ INVB: ['LAB', null], 'USG-ABD': ['RADIOLOGY', 'USG'] });
  });

  it('a hospital that never switched Radiology on keeps the old behaviour: scan-category items are listed and billed by OPD', async () => {
    const v = await k.consulting(k.C);
    await k.order(k.C, v.id, [k.C.items.labA!, k.C.items.xray!]);
    const lab = await k.get(k.C, 'recvLab', '/opd/investigations/pending');
    const mine = lab.body.items.find((i: Loose) => i.visitId === v.id);
    expect(mine.orders.map((o: Loose) => o.code).sort()).toEqual(['INVA', 'XR-CHEST']);
    const ids = await ordersOf(k.C, v.id);
    const billed = await k.post(k.C, 'recvLab', `/opd/visits/${v.id}/investigation-bills`, {
      orderIds: [ids['INVA'], ids['XR-CHEST']],
      idempotencyKey: k.uniq('KEY-RC'),
    });
    expect(billed.status).toBe(201);
    expect(billed.body.bill.totalPaise).toBe(70_000);
    // and the Radiology list is closed to it (the module is off)
    expect((await k.get(k.C, 'admin', '/radiology/orders/pending')).status).toBe(403);
  });

  it('the dashboard counts the scans and visits that wait', async () => {
    const home = await k.get(k.A, 'admin', '/radiology/home');
    expect(home.body.pendingOrders.scans).toBeGreaterThanOrEqual(3);
    expect(home.body.pendingOrders.visits).toBeGreaterThanOrEqual(2);
    // a doctor of the hospital does not get the numbers
    expect((await k.get(k.A, 'doc', '/radiology/home')).status).toBe(403);
  });
});
