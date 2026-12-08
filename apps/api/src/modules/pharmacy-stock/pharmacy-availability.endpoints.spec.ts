import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { AuthRedisService } from '../auth/auth-redis.service';
import { PHARMACIST_PERMISSIONS, PHARMACY_ADMIN_PERMISSIONS } from './pharmacy-roles';
import { PHARMACY_MODULE_CODE } from './pharmacy-stock.config';

prepareTestEnv();
process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';

const NOW = new Date('2026-12-04T20:00:00Z'); // the hospital day is 5 Dec 2026
const TODAY = '2026-12-05';

/** Pharmacy P6: the doctor's stock check over HTTP (hospigo_test). */
describe('Pharmacy availability for the doctor (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let A: KitHospital;
  let B: KitHospital;
  let t: Record<
    | 'admin'
    | 'adminEast'
    | 'checkOnly'
    | 'checkEast'
    | 'reader'
    | 'pharmacist'
    | 'receptionist'
    | 'nobody'
    | 'adminB',
    string
  >;
  let supplier: string;
  let seq = 0;
  const stamp = Date.now().toString(36).toUpperCase();
  const tag = () => `${stamp}${(seq += 1)}`;
  const key = (p = 'k') => `${p}-${tag()}-key`;
  const http = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const URL = '/pharmacy/stock/availability';

  const addMedicine = async (token = t.admin, body: Record<string, unknown> = {}) =>
    (
      await http()
        .post('/pharmacy/medicines')
        .set(as(token))
        .send({
          code: `AV${tag()}`,
          name: `Check medicine ${tag()}`,
          unitsPerPack: 10,
          packsPerBox: 5,
          ...body,
        })
    ).body as { id: string };
  const stock = async (
    token: string,
    supplierId: string,
    medicineId: string,
    packs: number,
    o: { expiry?: string } = {},
  ) => {
    const res = await http()
      .post('/pharmacy/stock/receipts')
      .set(as(token))
      .set('Idempotency-Key', key('grn'))
      .send({
        supplierId,
        supplierInvoiceNo: `INV-${tag()}`,
        receivedDate: TODAY,
        lines: [
          {
            medicineId,
            batchNumber: `LOT${tag()}`,
            expiry: o.expiry ?? '12/2031',
            enteredUnit: 'PACK',
            enteredQuantity: packs,
            freeQuantity: 0,
            enteredPricePaise: 10_000,
            mrpPerPackPaise: 20_000,
          },
        ],
      });
    expect(res.status).toBe(201);
  };
  const check = (token: string, ids: string) =>
    http().get(URL).set(as(token)).query({ medicineIds: ids });

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    app.get(AuthRedisService).setKeyPrefix(`avail-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('AVA');
    B = await kit.hospital('AVB');
    const pharmacy = await owner.module.findUniqueOrThrow({
      where: { code: PHARMACY_MODULE_CODE },
    });
    for (const h of [A, B]) {
      await owner.hospitalModuleSubscription.create({
        data: { tenantId: h.tenant, moduleId: pharmacy.id },
      });
      await owner.branchModule.create({
        data: {
          tenantId: h.tenant,
          branchId: h.main,
          moduleId: pharmacy.id,
          enabledByIndigo: true,
        },
      });
    }
    await owner.branchModule.create({
      data: { tenantId: A.tenant, branchId: A.east, moduleId: pharmacy.id, enabledByIndigo: true },
    });
    const role = (permissions: readonly string[]) => ({ permissions, scope: 'BRANCH' as const });
    const admin = await kit.person(A, 'pa', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const adminEast = await kit.person(A, 'pae', [A.east], role(PHARMACY_ADMIN_PERMISSIONS));
    const checkOnly = await kit.person(A, 'ck', [A.main], role(['pharmacy.stock.check']));
    const checkEast = await kit.person(A, 'cke', [A.east], role(['pharmacy.stock.check']));
    const reader = await kit.person(A, 'ro', [A.main], role(['pharmacy.stock.read']));
    const pharmacist = await kit.person(A, 'ph', [A.main], role(PHARMACIST_PERMISSIONS));
    const receptionist = await kit.person(A, 'rc', [A.main], role(['opd.patients.read']));
    const adminB = await kit.person(B, 'pab', [B.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const castA = await kit.cast(A);
    t = {
      admin: admin.token(A.main),
      adminEast: adminEast.token(A.east),
      checkOnly: checkOnly.token(A.main),
      checkEast: checkEast.token(A.east),
      reader: reader.token(A.main),
      pharmacist: pharmacist.token(A.main),
      receptionist: receptionist.token(A.main),
      nobody: castA.nobody,
      adminB: adminB.token(B.main),
    };
    supplier = (
      await http()
        .post('/pharmacy/suppliers')
        .set(as(t.admin))
        .send({ code: `S${tag()}`, name: 'Supplier A' })
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  it('no token is 401; a receptionist and a person with no Pharmacy tick are 403', async () => {
    expect((await http().get(URL).query({ medicineIds: 'x' })).status).toBe(401);
    for (const token of [t.receptionist, t.nobody]) {
      expect((await check(token, 'abc')).status).toBe(403);
    }
  });

  it('the check tick, the stock-read tick and the Pharmacist all get the answer; the check tick alone opens no other stock route', async () => {
    const m = await addMedicine();
    for (const token of [t.checkOnly, t.reader, t.pharmacist, t.admin]) {
      expect((await check(token, m.id)).status).toBe(200);
    }
    for (const url of [
      '/pharmacy/stock/overview',
      '/pharmacy/stock/batches',
      '/pharmacy/stock/settings',
    ]) {
      expect({ url, s: (await http().get(url).set(as(t.checkOnly))).status }).toEqual({
        url,
        s: 403,
      });
    }
    expect((await http().get('/pharmacy/medicines').set(as(t.checkOnly))).status).toBe(403);
  });

  it('gives the quantity that can be sold in the own branch, as units and as boxes, packs and units, and nothing else', async () => {
    const m = await addMedicine();
    await stock(t.admin, supplier, m.id, 7); // 70 units: 1 box (50), 4 packs... 20 units = 2 packs
    const res = await check(t.checkOnly, m.id);
    expect(res.status).toBe(200);
    expect(res.body.today).toBe(TODAY);
    expect(res.body.items).toEqual([
      {
        medicineId: m.id,
        availableUnits: 70,
        available: { boxes: 1, packs: 2, units: 0 },
        inStock: true,
        offForBranch: false,
        sameInStock: [],
        unit: null,
        packUnit: null,
        unitsPerPack: 10,
        packsPerBox: 5,
      },
    ]);
    // no batch, expiry, cost, price or supplier
    expect(JSON.stringify(res.body)).not.toMatch(/batch|expiry|cost|mrp|price|supplier|lot/i);
  });

  it('counts only this branch: stock in another branch of the same hospital is not available here', async () => {
    const m = await addMedicine();
    await stock(t.admin, supplier, m.id, 3);
    await stock(t.adminEast, supplier, m.id, 9);
    expect((await check(t.checkOnly, m.id)).body.items[0].availableUnits).toBe(30);
    expect((await check(t.checkEast, m.id)).body.items[0].availableUnits).toBe(90);
  });

  it('does not count expired stock, and a medicine with no stock reads as not in stock', async () => {
    const m = await addMedicine();
    const none = await addMedicine();
    await stock(t.admin, supplier, m.id, 2, { expiry: '12/2026' }); // sellable through 31 Dec 2026
    await stock(t.admin, supplier, m.id, 1, { expiry: '12/2031' });
    const both = await check(t.checkOnly, `${m.id},${none.id}`);
    const of = (id: string) =>
      both.body.items.find((i: { medicineId: string }) => i.medicineId === id);
    expect(of(m.id).availableUnits).toBe(30);
    expect(of(none.id)).toMatchObject({ availableUnits: 0, inStock: false });
    clock.set(new Date('2027-01-05T06:00:00Z')); // the short-dated pack has expired
    try {
      const after = await check(t.checkOnly, m.id);
      expect(after.body.items[0].availableUnits).toBe(10);
      // the day it expires it still counts (sellable through the expiry date)
      clock.set(new Date('2026-12-31T06:00:00Z'));
      expect((await check(t.checkOnly, m.id)).body.items[0].availableUnits).toBe(30);
    } finally {
      clock.set(NOW);
    }
  });

  it('a medicine switched off for the branch reads as not available there', async () => {
    const m = await addMedicine();
    await stock(t.admin, supplier, m.id, 2);
    await http()
      .put(`/pharmacy/medicines/${m.id}/branches/${A.main}`)
      .set(as(t.admin))
      .send({ enabled: false });
    const res = await check(t.checkOnly, m.id);
    expect(res.body.items[0]).toMatchObject({
      availableUnits: 0,
      inStock: false,
      offForBranch: true,
    });
  });

  it("another hospital's medicine is not shown, unknown ids are left out, and duplicates count once", async () => {
    const m = await addMedicine();
    const other = await addMedicine(t.adminB);
    await stock(t.admin, supplier, m.id, 1);
    const res = await check(t.checkOnly, `${m.id},${m.id},${other.id},nosuchmedicine`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { medicineId: string }) => i.medicineId)).toEqual([m.id]);
    expect((await check(t.adminB, m.id)).body.items).toEqual([]);
  });

  it('refuses no ids, too many ids and odd characters', async () => {
    const ids = Array.from({ length: 21 }, (_, i) => `m${i}`).join(',');
    for (const [q, reason] of [
      ['', 'REQUIRED'],
      [' , ,', 'REQUIRED'],
      [ids, 'TOO_MANY'],
      ['bad id!', 'ID_INVALID'],
      ['a;b', 'ID_INVALID'],
    ] as const) {
      const res = await check(t.checkOnly, q);
      expect({ q, status: res.status, reason: res.body.reason }).toEqual({
        q,
        status: 400,
        reason,
      });
    }
    expect((await http().get(URL).set(as(t.checkOnly))).status).toBe(400);
    expect(
      (await check(t.checkOnly, Array.from({ length: 20 }, (_, i) => `m${i}`).join(','))).status,
    ).toBe(200);
  });

  it('with the Pharmacy switched off for the branch the check answers 403, even with the tick', async () => {
    const pharmacy = await owner.module.findUniqueOrThrow({
      where: { code: PHARMACY_MODULE_CODE },
    });
    await owner.branchModule.updateMany({
      where: { tenantId: A.tenant, branchId: A.east, moduleId: pharmacy.id },
      data: { enabledByIndigo: false },
    });
    try {
      expect((await check(t.checkEast, 'abc')).status).toBe(403);
    } finally {
      await owner.branchModule.updateMany({
        where: { tenantId: A.tenant, branchId: A.east, moduleId: pharmacy.id },
        data: { enabledByIndigo: true },
      });
    }
  });
});
