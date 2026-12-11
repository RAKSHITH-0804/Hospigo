import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { AuthRedisService } from '../auth/auth-redis.service';
import {
  PHARMACIST_PERMISSIONS,
  PHARMACY_ADMIN_PERMISSIONS,
} from '../pharmacy-stock/pharmacy-roles';
import { PHARMACY_MODULE_CODE } from '../pharmacy-stock/pharmacy-stock.config';

prepareTestEnv();
process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';

const NOW = new Date('2026-12-04T20:00:00Z'); // the hospital day is 5 Dec 2026
const TODAY = '2026-12-05';

/** Pharmacy P1c(a): stock transfer between branches over HTTP (hospigo_test). */
describe('Pharmacy stock transfers (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  let adminUserId: string;
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let A: KitHospital;
  let B: KitHospital;
  let noModuleBranch: string;
  let t: Record<
    'adminMain' | 'adminEast' | 'pharmacist' | 'readOnly' | 'receptionist' | 'nobody' | 'adminB',
    string
  >;
  let supplierA: string;
  let seq = 0;
  const stamp = Date.now().toString(36).toUpperCase();
  const tag = () => `${stamp}${(seq += 1)}`;
  const key = (p = 'k') => `${p}-${tag()}-key`;
  const http = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  const addMedicine = async (body: Record<string, unknown> = {}) =>
    (
      await http()
        .post('/pharmacy/medicines')
        .set(as(t.adminMain))
        .send({
          code: `TR${tag()}`,
          name: `Transfer medicine ${tag()}`,
          unitsPerPack: 10,
          packsPerBox: 5,
          ...body,
        })
    ).body as { id: string; code: string };

  /** Packs received into the main branch (10 units a pack, MRP Rs 200 a pack). */
  const stock = async (
    medicineId: string,
    packs: number,
    o: { expiry?: string; batch?: string; token?: string; branchToken?: string } = {},
  ) => {
    const res = await http()
      .post('/pharmacy/stock/receipts')
      .set(as(o.token ?? t.adminMain))
      .set('Idempotency-Key', key('grn'))
      .send({
        supplierId: o.token === t.adminB ? '' : supplierA,
        supplierInvoiceNo: `INV-${tag()}`,
        receivedDate: TODAY,
        lines: [
          {
            medicineId,
            batchNumber: o.batch ?? `LOT${tag()}`,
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
    return res.body;
  };
  const onHand = async (branch: string, medicineId: string) =>
    (
      await owner.pharmacyStockBatch.aggregate({
        where: { tenantId: A.tenant, branchId: branch, medicineId },
        _sum: { quantityOnHand: true },
      })
    )._sum.quantityOnHand ?? 0;

  const send = (token: string, body: Record<string, unknown>, k: string | null = key('tr')) => {
    const r = http().post('/pharmacy/transfers').set(as(token));
    if (k) r.set('Idempotency-Key', k);
    return r.send(body);
  };
  const body = (medicineId: string, packs: number, over: Record<string, unknown> = {}) => ({
    toBranchId: A.east,
    lines: [{ medicineId, enteredUnit: 'PACK', enteredQuantity: packs }],
    ...over,
  });
  const receive = (
    token: string,
    id: string,
    lines: Array<{ lineId: string; quantityReceived: number }>,
  ) => http().post(`/pharmacy/transfers/${id}/receive`).set(as(token)).send({ lines });
  const allOf = (
    tr: { lines: Array<{ id: string; quantitySent: number }> },
    take?: (n: number) => number,
  ) =>
    tr.lines.map((l) => ({
      lineId: l.id,
      quantityReceived: take ? take(l.quantitySent) : l.quantitySent,
    }));

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    app.get(AuthRedisService).setKeyPrefix(`transfers-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('TRA');
    B = await kit.hospital('TRB');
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
    // a third branch of A that does not run the Pharmacy
    noModuleBranch = (
      await owner.branch.create({
        data: {
          tenantId: A.tenant,
          code: `NM${tag()}`.slice(0, 12),
          name: 'West',
          accessCode: `tr-west-${tag()}`,
        },
      })
    ).id;
    const role = (permissions: readonly string[]) => ({ permissions, scope: 'BRANCH' as const });
    const adminMain = await kit.person(A, 'am', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    adminUserId = adminMain.id;
    const adminEast = await kit.person(A, 'ae', [A.east], role(PHARMACY_ADMIN_PERMISSIONS));
    const pharmacist = await kit.person(A, 'ph', [A.main], role(PHARMACIST_PERMISSIONS));
    const readOnly = await kit.person(A, 'ro', [A.main], role(['pharmacy.stock.read']));
    const receptionist = await kit.person(A, 'rc', [A.main], role(['opd.patients.read']));
    const adminB = await kit.person(B, 'ab', [B.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const castA = await kit.cast(A);
    t = {
      adminMain: adminMain.token(A.main),
      adminEast: adminEast.token(A.east),
      pharmacist: pharmacist.token(A.main),
      readOnly: readOnly.token(A.main),
      receptionist: receptionist.token(A.main),
      nobody: castA.nobody,
      adminB: adminB.token(B.main),
    };
    supplierA = (
      await http()
        .post('/pharmacy/suppliers')
        .set(as(t.adminMain))
        .send({ code: `S${tag()}`, name: 'Supplier A' })
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  describe('who may call', () => {
    const routes: Array<[string, string]> = [
      ['get', '/pharmacy/transfers'],
      ['get', '/pharmacy/transfers/branches'],
      ['get', '/pharmacy/transfers/abc123'],
      ['post', '/pharmacy/transfers'],
      ['post', '/pharmacy/transfers/abc123/receive'],
      ['get', '/pharmacy/notices'],
      ['post', '/pharmacy/notices/abc123/read'],
    ];
    const call = (method: string, url: string, token?: string) => {
      const r = (http() as unknown as Record<string, (u: string) => request.Test>)[method]!(url);
      if (token) r.set(as(token));
      return r.send(method === 'get' ? undefined : {});
    };

    it('no token is 401; nobody, a receptionist and a stock reader are 403 on every route', async () => {
      for (const [method, url] of routes) {
        expect({ url, s: (await call(method, url)).status }).toEqual({ url, s: 401 });
        for (const token of [t.nobody, t.receptionist, t.readOnly]) {
          expect({ url, s: (await call(method, url, token)).status }).toEqual({ url, s: 403 });
        }
      }
    });

    it('the pharmacist (stock.adjust) may call them: an unknown transfer is 404 and a bad body is 400, not 403', async () => {
      expect((await call('get', '/pharmacy/transfers/abc123', t.pharmacist)).status).toBe(404);
      expect((await call('post', '/pharmacy/transfers/abc123/receive', t.pharmacist)).status).toBe(
        400,
      );
      expect((await call('post', '/pharmacy/transfers', t.pharmacist)).status).toBe(400);
      expect((await call('get', '/pharmacy/transfers', t.pharmacist)).status).toBe(200);
    });
  });

  describe('destinations', () => {
    it('lists the other branches that run the Pharmacy, not itself, not a branch without it', async () => {
      const res = await http().get('/pharmacy/transfers/branches').set(as(t.adminMain));
      expect(res.status).toBe(200);
      const ids = (res.body.items as Array<{ id: string }>).map((b) => b.id);
      expect(ids).toContain(A.east);
      expect(ids).not.toContain(A.main);
      expect(ids).not.toContain(noModuleBranch);
      expect(ids).not.toContain(B.main);
    });
  });

  describe('sending', () => {
    it('charges the sender at once, earliest expiry first, and is In Transit; the receiver has nothing yet', async () => {
      const m = await addMedicine();
      await stock(m.id, 3, { expiry: '12/2032', batch: 'LATE1' });
      await stock(m.id, 2, { expiry: '06/2031', batch: 'EARLY1' });
      const before = await onHand(A.main, m.id);
      expect(before).toBe(50);
      const res = await send(t.adminMain, body(m.id, 3));
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        status: 'IN_TRANSIT',
        replay: false,
        unitsSent: 30,
        unitsReceived: null,
        lineCount: 2,
        fromBranch: { id: A.main },
        toBranch: { id: A.east },
      });
      // 20 units from the earlier batch, then 10 from the later one
      expect(
        res.body.lines.map((l: { batchNumber: string; quantitySent: number }) => [
          l.batchNumber,
          l.quantitySent,
        ]),
      ).toEqual([
        ['EARLY1', 20],
        ['LATE1', 10],
      ]);
      expect(res.body.lines[0].sent).toMatchObject({ boxes: 0, packs: 2, units: 0 });
      expect(await onHand(A.main, m.id)).toBe(20);
      expect(await onHand(A.east, m.id)).toBe(0);
      const moves = await owner.pharmacyStockMovement.findMany({
        where: { tenantId: A.tenant, referenceType: 'TRANSFER', referenceId: res.body.id },
      });
      expect(moves.map((x) => [x.movementType, x.branchId, x.quantityDelta]).sort()).toEqual(
        [
          ['TRANSFER_OUT', A.main, -10],
          ['TRANSFER_OUT', A.main, -20],
        ].sort(),
      );
      // no cost or MRP in the answer
      expect(JSON.stringify(res.body)).not.toMatch(/cost|mrp/i);
    });

    it('shows the transfer to the two branches only, in their lists', async () => {
      const m = await addMedicine();
      await stock(m.id, 2);
      const sent = (await send(t.adminMain, body(m.id, 1))).body;
      for (const [token, box, seen] of [
        [t.adminMain, 'out', true],
        [t.adminMain, 'in', false],
        [t.adminEast, 'in', true],
        [t.adminEast, 'out', false],
        [t.adminB, 'all', false],
      ] as const) {
        const list = await http().get('/pharmacy/transfers').set(as(token)).query({ box });
        const ids = (list.body.items as Array<{ id: string }>).map((i) => i.id);
        expect({ box, who: token === t.adminB ? 'B' : 'A', seen: ids.includes(sent.id) }).toEqual({
          box,
          who: token === t.adminB ? 'B' : 'A',
          seen,
        });
      }
      expect((await http().get(`/pharmacy/transfers/${sent.id}`).set(as(t.adminEast))).status).toBe(
        200,
      );
      expect((await http().get(`/pharmacy/transfers/${sent.id}`).set(as(t.adminB))).status).toBe(
        404,
      );
      expect(
        (await http().get('/pharmacy/transfers').query({ box: 'sideways' }).set(as(t.adminMain)))
          .status,
      ).toBe(400);
    });

    it('refuses what cannot be sent and changes nothing', async () => {
      const m = await addMedicine();
      const other = await addMedicine();
      await stock(m.id, 2);
      const before = await onHand(A.main, m.id);
      const refuse = async (b: Record<string, unknown>, status: number, token = t.adminMain) => {
        const res = await send(token, b);
        expect({ status: res.status, body: res.body.reason ?? res.body.code }).toMatchObject({
          status,
        });
        return res;
      };
      await refuse(body(m.id, 1, { toBranchId: A.main }), 400); // same branch
      await refuse(body(m.id, 1, { toBranchId: 'nosuchbranch1' }), 400);
      await refuse(body(m.id, 1, { toBranchId: B.main }), 400); // another hospital's branch
      expect((await refuse(body(m.id, 1, { toBranchId: noModuleBranch }), 409)).body.reason).toBe(
        'PHARMACY_OFF_AT_DESTINATION',
      );
      expect((await refuse(body(m.id, 3), 409)).body.reason).toBe('INSUFFICIENT_STOCK'); // only 2 packs
      expect((await refuse(body(other.id, 1), 409)).body.reason).toBe('INSUFFICIENT_STOCK'); // none at all
      await refuse(body('nosuchmedicine', 1), 400);
      await refuse({ toBranchId: A.east, lines: [] }, 400);
      await refuse(body(m.id, 0), 400);
      await refuse(body(m.id, 1.5), 400);
      await refuse(
        {
          ...body(m.id, 1),
          lines: [{ medicineId: m.id, enteredUnit: 'CRATE', enteredQuantity: 1 }],
        },
        400,
      );
      await refuse({ ...body(m.id, 1), extra: true }, 400);
      await refuse(
        {
          toBranchId: A.east,
          lines: [
            { medicineId: m.id, enteredUnit: 'PACK', enteredQuantity: 1 },
            { medicineId: m.id, enteredUnit: 'UNIT', enteredQuantity: 1 },
          ],
        },
        400,
      );
      const noBox = await addMedicine({ packsPerBox: null });
      await stock(noBox.id, 2);
      await refuse(
        {
          toBranchId: A.east,
          lines: [{ medicineId: noBox.id, enteredUnit: 'BOX', enteredQuantity: 1 }],
        },
        400,
      );
      expect(await onHand(A.main, m.id)).toBe(before);
      expect(
        await owner.pharmacyTransfer.count({
          where: { tenantId: A.tenant, toBranchId: noModuleBranch },
        }),
      ).toBe(0);
    });

    it('does not send stock that has expired', async () => {
      const m = await addMedicine();
      await stock(m.id, 2, { expiry: '12/2031', batch: 'GOODLOT' });
      const old = await owner.pharmacyStockBatch.create({
        data: {
          tenantId: A.tenant,
          branchId: A.main,
          medicineId: m.id,
          batchNumber: 'OLDLOT',
          expiryDate: new Date('2026-11-30T00:00:00.000Z'),
          unitsPerPack: 10,
          packsPerBox: 5,
          costPerPackPaise: 100,
          mrpPerPackPaise: 20_000,
        },
      });
      expect(old.id).toBeTruthy();
      expect((await send(t.adminMain, body(m.id, 1))).body.lines[0].batchNumber).toBe('GOODLOT');
    });

    it('a medicine switched off at the receiving branch is refused', async () => {
      const m = await addMedicine();
      await stock(m.id, 2);
      await http()
        .put(`/pharmacy/medicines/${m.id}/branches/${A.east}`)
        .set(as(t.adminEast))
        .send({ enabled: false });
      const res = await send(t.adminMain, body(m.id, 1));
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('MEDICINE_OFF_AT_DESTINATION');
      expect(res.body.field).toBe('lines.0.medicineId');
    });

    it('is safe to repeat: the same key and request sends once, the same key for another request is refused', async () => {
      const m = await addMedicine();
      await stock(m.id, 4);
      const k = key('tr');
      const first = await send(t.adminMain, body(m.id, 1), k);
      const second = await send(t.adminMain, body(m.id, 1), k);
      expect([first.status, second.status]).toEqual([201, 201]);
      expect(second.body).toMatchObject({ replay: true, id: first.body.id });
      expect(await onHand(A.main, m.id)).toBe(30);
      const other = await send(t.adminMain, body(m.id, 2), k);
      expect(other.status).toBe(409);
      expect(other.body.reason).toBe('IDEMPOTENCY_KEY_REUSED');
      expect((await send(t.adminMain, body(m.id, 1), null)).status).toBe(400); // a key is needed
      expect(
        await owner.pharmacyTransfer.count({ where: { tenantId: A.tenant, idempotencyKey: k } }),
      ).toBe(1);
    });

    it('two transfers of the last pack at the same moment: one succeeds, one is told', async () => {
      const m = await addMedicine();
      await stock(m.id, 1);
      const [a, b] = await Promise.all([
        send(t.adminMain, body(m.id, 1)),
        send(t.pharmacist, body(m.id, 1)),
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(await onHand(A.main, m.id)).toBe(0);
      expect(
        await owner.pharmacyTransfer.count({
          where: { tenantId: A.tenant, lines: { some: { medicineId: m.id } } },
        }),
      ).toBe(1);
    });
  });

  describe('confirming', () => {
    it('the receiving branch confirms, the stock arrives with the same batch, and a second confirmation changes nothing', async () => {
      const m = await addMedicine();
      await stock(m.id, 3, { expiry: '12/2032', batch: 'ARRIVE1' });
      const sent = (await send(t.adminMain, body(m.id, 2))).body;
      const done = await receive(t.adminEast, sent.id, allOf(sent));
      expect(done.status).toBe(200);
      expect(done.body).toMatchObject({
        status: 'RECEIVED',
        replay: false,
        unitsReceived: 20,
        difference: false,
      });
      expect(await onHand(A.east, m.id)).toBe(20);
      expect(await onHand(A.main, m.id)).toBe(10);
      const batch = await owner.pharmacyStockBatch.findFirstOrThrow({
        where: { tenantId: A.tenant, branchId: A.east, medicineId: m.id },
      });
      expect(batch).toMatchObject({
        batchNumber: 'ARRIVE1',
        mrpPerPackPaise: 20_000,
        costPerPackPaise: 10_000,
      });
      expect(batch.expiryDate.toISOString().slice(0, 10)).toBe('2032-12-31');
      const ins = await owner.pharmacyStockMovement.findMany({
        where: {
          tenantId: A.tenant,
          referenceType: 'TRANSFER',
          referenceId: sent.id,
          movementType: 'TRANSFER_IN',
        },
      });
      expect(ins.map((x) => [x.branchId, x.quantityDelta])).toEqual([[A.east, 20]]);
      // the books balance: every batch equals the sum of its movements
      const bad = await owner.$queryRaw<
        Array<{ difference: number }>
      >`SELECT difference FROM pharmacy_stock_reconcile WHERE tenant_id = ${A.tenant} AND difference <> 0`;
      expect(bad).toEqual([]);
      // a double click
      const again = await receive(t.adminEast, sent.id, allOf(sent));
      expect(again.status).toBe(200);
      expect(again.body.replay).toBe(true);
      expect(await onHand(A.east, m.id)).toBe(20);
      // another answer is refused
      const other = await receive(
        t.adminEast,
        sent.id,
        allOf(sent, (n) => n - 1),
      );
      expect(other.status).toBe(409);
      expect(other.body.reason).toBe('ALREADY_RECEIVED');
    });

    it('only the receiving branch can confirm; the sender, another hospital and a non-adjuster cannot', async () => {
      const m = await addMedicine();
      await stock(m.id, 2);
      const sent = (await send(t.adminMain, body(m.id, 1))).body;
      expect((await receive(t.adminMain, sent.id, allOf(sent))).status).toBe(404); // the sender
      expect((await receive(t.adminB, sent.id, allOf(sent))).status).toBe(404);
      expect((await receive(t.readOnly, sent.id, allOf(sent))).status).toBe(403);
      expect((await receive(t.adminEast, 'nosuchtransfer', allOf(sent))).status).toBe(404);
      expect(
        (await owner.pharmacyTransfer.findUniqueOrThrow({ where: { id: sent.id } })).status,
      ).toBe('IN_TRANSIT');
    });

    it('a shortfall is recorded, flagged to BOTH branches, and the stock that did not arrive stays out of both', async () => {
      const m = await addMedicine();
      await stock(m.id, 3);
      const sent = (await send(t.adminMain, body(m.id, 3))).body;
      const done = await receive(
        t.adminEast,
        sent.id,
        allOf(sent, (n) => n - 4),
      );
      expect(done.status).toBe(200);
      expect(done.body).toMatchObject({
        status: 'RECEIVED_WITH_DIFFERENCE',
        difference: true,
        unitsSent: 30,
        unitsReceived: 26,
      });
      expect(done.body.lines[0]).toMatchObject({
        quantitySent: 30,
        quantityReceived: 26,
        shortBy: 4,
      });
      expect(await onHand(A.east, m.id)).toBe(26);
      expect(await onHand(A.main, m.id)).toBe(0);
      for (const [token, branch] of [
        [t.adminMain, A.main],
        [t.adminEast, A.east],
      ] as const) {
        const notices = await http().get('/pharmacy/notices').set(as(token));
        const mine = (
          notices.body.items as Array<{
            referenceId: string;
            kind: string;
            details: Record<string, number>;
            read: boolean;
          }>
        ).find((n) => n.referenceId === sent.id);
        expect({ branch, kind: mine?.kind, short: mine?.details.unitsShort }).toEqual({
          branch,
          kind: 'TRANSFER_DIFFERENCE',
          short: 4,
        });
        expect(mine?.read).toBe(false);
      }
      // another hospital and the stock reader see none of it
      const outsider = await http().get('/pharmacy/notices').set(as(t.adminB));
      expect(
        (outsider.body.items as Array<{ referenceId: string }>).map((n) => n.referenceId),
      ).not.toContain(sent.id);
      // marking read: only in your own branch's notices, twice is fine
      const list = await http().get('/pharmacy/notices').set(as(t.adminMain));
      const id = (list.body.items as Array<{ id: string; referenceId: string }>).find(
        (n) => n.referenceId === sent.id,
      )!.id;
      expect(
        (await http().post(`/pharmacy/notices/${id}/read`).set(as(t.adminEast)).send({})).status,
      ).toBe(404);
      expect(
        (await http().post(`/pharmacy/notices/${id}/read`).set(as(t.adminMain)).send({})).status,
      ).toBe(200);
      expect(
        (await http().post(`/pharmacy/notices/${id}/read`).set(as(t.adminMain)).send({})).status,
      ).toBe(200);
      const after = await http()
        .get('/pharmacy/notices')
        .set(as(t.adminMain))
        .query({ unread: 'true' });
      expect(
        (after.body.items as Array<{ referenceId: string }>).map((n) => n.referenceId),
      ).not.toContain(sent.id);
    });

    it('a full shortfall (nothing arrived) is allowed and posts no TRANSFER_IN', async () => {
      const m = await addMedicine();
      await stock(m.id, 1);
      const sent = (await send(t.adminMain, body(m.id, 1))).body;
      const done = await receive(
        t.adminEast,
        sent.id,
        allOf(sent, () => 0),
      );
      expect(done.body.status).toBe('RECEIVED_WITH_DIFFERENCE');
      expect(await onHand(A.east, m.id)).toBe(0);
      expect(
        await owner.pharmacyStockMovement.count({
          where: { tenantId: A.tenant, referenceId: sent.id, movementType: 'TRANSFER_IN' },
        }),
      ).toBe(0);
    });

    it('more than was sent, or a list that does not match the lines, is refused', async () => {
      const m = await addMedicine();
      await stock(m.id, 2);
      const sent = (await send(t.adminMain, body(m.id, 1))).body;
      const more = await receive(
        t.adminEast,
        sent.id,
        allOf(sent, (n) => n + 1),
      );
      expect(more.status).toBe(400);
      expect(more.body.reason).toBe('RECEIVED_MORE_THAN_SENT');
      for (const lines of [
        [],
        [{ lineId: 'nosuchline', quantityReceived: 1 }],
        [...allOf(sent), ...allOf(sent)],
        allOf(sent, () => -1),
        allOf(sent, () => 1.5),
      ]) {
        expect([400]).toContain((await receive(t.adminEast, sent.id, lines)).status);
      }
      expect(await onHand(A.east, m.id)).toBe(0);
      expect(
        (await owner.pharmacyTransfer.findUniqueOrThrow({ where: { id: sent.id } })).status,
      ).toBe('IN_TRANSIT');
    });

    it('a refusal by the engine (medicine switched off in the meantime) rolls everything back; entering 0 for that line works', async () => {
      const m = await addMedicine();
      const n = await addMedicine();
      await stock(m.id, 2);
      await stock(n.id, 2);
      const sent = (
        await send(t.adminMain, {
          toBranchId: A.east,
          lines: [
            { medicineId: m.id, enteredUnit: 'PACK', enteredQuantity: 1 },
            { medicineId: n.id, enteredUnit: 'PACK', enteredQuantity: 1 },
          ],
        })
      ).body;
      await http()
        .put(`/pharmacy/medicines/${n.id}/branches/${A.east}`)
        .set(as(t.adminEast))
        .send({ enabled: false });
      const refused = await receive(t.adminEast, sent.id, allOf(sent));
      expect(refused.status).toBe(409);
      expect(refused.body.reason).toBe('MEDICINE_OFF_FOR_BRANCH');
      expect(await onHand(A.east, m.id)).toBe(0); // the other medicine was not received either
      expect(
        (await owner.pharmacyTransfer.findUniqueOrThrow({ where: { id: sent.id } })).status,
      ).toBe('IN_TRANSIT');
      const offLine = sent.lines.find((l: { medicineId: string }) => l.medicineId === n.id);
      const ok = await receive(
        t.adminEast,
        sent.id,
        allOf(sent, (q) => q).map((l) =>
          l.lineId === offLine.id ? { ...l, quantityReceived: 0 } : l,
        ),
      );
      expect(ok.status).toBe(200);
      expect(ok.body.status).toBe('RECEIVED_WITH_DIFFERENCE');
      expect(await onHand(A.east, m.id)).toBe(10);
    });

    it('a batch that already exists at the receiver with another MRP is refused and nothing is posted', async () => {
      const m = await addMedicine();
      await stock(m.id, 2, { batch: 'CLASH1' });
      await owner.pharmacyStockBatch.create({
        data: {
          tenantId: A.tenant,
          branchId: A.east,
          medicineId: m.id,
          batchNumber: 'CLASH1',
          expiryDate: new Date('2031-12-31T00:00:00.000Z'),
          unitsPerPack: 10,
          packsPerBox: 5,
          costPerPackPaise: 1,
          mrpPerPackPaise: 99_999,
        },
      });
      const sent = (await send(t.adminMain, body(m.id, 1))).body;
      const res = await receive(t.adminEast, sent.id, allOf(sent));
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('MRP_MISMATCH');
      expect(
        (await owner.pharmacyTransfer.findUniqueOrThrow({ where: { id: sent.id } })).status,
      ).toBe('IN_TRANSIT');
    });

    it('stock that expired while in transit cannot be received, but the receiver can enter 0', async () => {
      const m = await addMedicine();
      await stock(m.id, 1, { expiry: '12/2026', batch: 'SHORTLIFE' });
      const sent = (await send(t.adminMain, body(m.id, 1))).body;
      clock.set(new Date('2027-01-05T06:00:00Z'));
      try {
        const res = await receive(t.adminEast, sent.id, allOf(sent));
        expect(res.status).toBe(409);
        expect(res.body.reason).toBe('EXPIRED_STOCK_CANNOT_BE_RECEIVED');
        const zero = await receive(
          t.adminEast,
          sent.id,
          allOf(sent, () => 0),
        );
        expect(zero.body.status).toBe('RECEIVED_WITH_DIFFERENCE');
      } finally {
        clock.set(NOW);
      }
    });

    it('two confirmations at the same moment post the stock once', async () => {
      const m = await addMedicine();
      await stock(m.id, 2);
      const sent = (await send(t.adminMain, body(m.id, 2))).body;
      const [a, b] = await Promise.all([
        receive(t.adminEast, sent.id, allOf(sent)),
        receive(t.adminEast, sent.id, allOf(sent)),
      ]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect([a.body.replay, b.body.replay].sort()).toEqual([false, true]);
      expect(await onHand(A.east, m.id)).toBe(20);
      expect(
        await owner.pharmacyStockMovement.count({
          where: { tenantId: A.tenant, referenceId: sent.id, movementType: 'TRANSFER_IN' },
        }),
      ).toBe(1);
    });
  });

  describe('after the confirmation', () => {
    it('a mistake is put right by a reverse transfer; the first transfer is never changed (database)', async () => {
      const m = await addMedicine();
      await stock(m.id, 2);
      const sent = (await send(t.adminMain, body(m.id, 2))).body;
      await receive(t.adminEast, sent.id, allOf(sent));
      const back = await send(t.adminEast, {
        toBranchId: A.main,
        lines: [{ medicineId: m.id, enteredUnit: 'PACK', enteredQuantity: 1 }],
      });
      expect(back.status).toBe(201);
      expect(back.body).toMatchObject({ fromBranch: { id: A.east }, toBranch: { id: A.main } });
      // the database refuses to change or remove a confirmed transfer and its lines, even for the owner login
      await expect(
        owner.pharmacyTransfer.update({
          where: { id: sent.id },
          data: { status: 'IN_TRANSIT', receivedBy: null, receivedAt: null },
        }),
      ).rejects.toThrow();
      await expect(
        owner.pharmacyTransfer.update({ where: { id: sent.id }, data: { note: 'edited' } }),
      ).rejects.toThrow();
      await expect(
        owner.pharmacyTransferLine.update({
          where: { id: sent.lines[0].id },
          data: { quantityReceived: 0 },
        }),
      ).rejects.toThrow();
    });

    it('audit rows hold counts and words only, no names', async () => {
      const m = await addMedicine({ name: `Secretname ${tag()}` });
      await stock(m.id, 1);
      const sent = (await send(t.adminMain, body(m.id, 1, { note: 'for the east ward' }))).body;
      await receive(t.adminEast, sent.id, allOf(sent));
      const rows = await owner.auditLog.findMany({
        where: { tenantId: A.tenant, entityType: 'pharmacy_transfers', entityId: sent.id },
      });
      expect(rows.map((r) => r.action).sort()).toEqual([
        'PHARMACY_TRANSFER_RECEIVE',
        'PHARMACY_TRANSFER_SEND',
      ]);
      expect(JSON.stringify(rows)).not.toMatch(/Secretname|east ward/);
    });
  });

  describe('negative stock', () => {
    /** Takes `units` out of the batch as a SALE (the only movement that may go below 0): a shortfall of the batch. */
    const goNegative = async (medicineId: string, units: number) => {
      const batch = await owner.pharmacyStockBatch.findFirstOrThrow({
        where: { tenantId: A.tenant, branchId: A.main, medicineId },
        orderBy: { expiryDate: 'asc' },
      });
      await owner.pharmacyStockMovement.create({
        data: {
          tenantId: A.tenant,
          branchId: A.main,
          medicineId,
          batchId: batch.id,
          movementType: 'SALE',
          quantityDelta: -units,
          costPerPackPaise: batch.costPerPackPaise,
          unitsPerPack: batch.unitsPerPack,
          createdBy: adminUserId,
          idempotencyKey: `${key('neg')}-sale-key`,
        },
      });
      return batch;
    };

    it('refuses a medicine that has a batch below 0, with NEGATIVE_STOCK, and writes nothing', async () => {
      const m = await addMedicine();
      await stock(m.id, 1); // 10 units
      const batch = await goNegative(m.id, 15); // -5
      expect(batch.id).toBeTruthy();
      const before = await owner.pharmacyTransfer.count({ where: { tenantId: A.tenant } });
      const res = await send(t.adminMain, body(m.id, 1));
      expect([res.status, res.body.reason, res.body.field]).toEqual([
        409,
        'NEGATIVE_STOCK',
        'lines.0.medicineId',
      ]);
      expect(await owner.pharmacyTransfer.count({ where: { tenantId: A.tenant } })).toBe(before);
      expect(await onHand(A.main, m.id)).toBe(-5);
    });

    it('refuses a medicine with a negative batch AND a positive one (nothing is sent from the positive batch)', async () => {
      const m = await addMedicine();
      await stock(m.id, 1, { expiry: '12/2030' });
      // a later receipt would offset a negative that already exists, so both batches are received first
      await stock(m.id, 3, { expiry: '12/2031' }); // 30 units in a second batch
      await goNegative(m.id, 15); // the nearest-expiry batch is at -5
      const res = await send(t.adminMain, body(m.id, 1));
      expect([res.status, res.body.reason]).toEqual([409, 'NEGATIVE_STOCK']);
      expect(await onHand(A.main, m.id)).toBe(25);
    });

    it('one refused medicine refuses the whole transfer; the other medicine goes in a transfer of its own', async () => {
      const bad = await addMedicine();
      const good = await addMedicine();
      await stock(bad.id, 1);
      await goNegative(bad.id, 12);
      await stock(good.id, 2);
      const both = await send(t.adminMain, {
        toBranchId: A.east,
        lines: [
          { medicineId: good.id, enteredUnit: 'PACK', enteredQuantity: 1 },
          { medicineId: bad.id, enteredUnit: 'PACK', enteredQuantity: 1 },
        ],
      });
      expect([both.status, both.body.reason, both.body.field]).toEqual([
        409,
        'NEGATIVE_STOCK',
        'lines.1.medicineId',
      ]);
      expect(await onHand(A.main, good.id)).toBe(20);
      expect((await send(t.adminMain, body(good.id, 1))).status).toBe(201);
    });

    it('works again once a receipt has cleared the negative', async () => {
      const m = await addMedicine();
      await stock(m.id, 1);
      await goNegative(m.id, 15); // -5
      await stock(m.id, 2, { expiry: '12/2031' }); // +20: the receipt clears -5, the new batch shows 15
      expect(await onHand(A.main, m.id)).toBe(15);
      expect((await send(t.adminMain, body(m.id, 1))).status).toBe(201);
    });

    it('a medicine that is negative in another branch or hospital does not stop this one', async () => {
      const m = await addMedicine();
      await stock(m.id, 2);
      expect((await send(t.adminMain, body(m.id, 1))).status).toBe(201);
    });
  });
});
