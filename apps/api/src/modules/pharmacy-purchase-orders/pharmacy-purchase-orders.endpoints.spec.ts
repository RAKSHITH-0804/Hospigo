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

const NOW = new Date('2026-12-04T20:00:00Z'); // the hospital day is 5 Dec 2026, financial year 2026-27
const TODAY = '2026-12-05';

/** Pharmacy P1b: purchase orders over HTTP (hospigo_test). */
describe('Pharmacy purchase orders (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let A: KitHospital;
  let B: KitHospital;
  let t: Record<
    | 'admin'
    | 'buyer'
    | 'adminEast'
    | 'pharmacist'
    | 'readOnly'
    | 'receptionist'
    | 'nobody'
    | 'adminB',
    string
  >;
  let supplier: string;
  let supplier2: string;
  let supplierB: string;
  let seq = 0;
  const stamp = Date.now().toString(36).toUpperCase();
  const tag = () => `${stamp}${(seq += 1)}`;
  const key = (p = 'k') => `${p}-${tag()}-key`;
  const http = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const PO = '/pharmacy/purchase-orders';

  const addMedicine = async (token = t.admin, body: Record<string, unknown> = {}) =>
    (
      await http()
        .post('/pharmacy/medicines')
        .set(as(token))
        .send({
          code: `PO${tag()}`,
          name: `Order medicine ${tag()}`,
          unitsPerPack: 10,
          packsPerBox: 5,
          ...body,
        })
    ).body as { id: string; code: string };
  const addSupplier = async (token = t.admin) =>
    (
      await http()
        .post('/pharmacy/suppliers')
        .set(as(token))
        .send({ code: `S${tag()}`, name: `Supplier ${tag()}` })
    ).body.id as string;

  const line = (medicineId: string, over: Record<string, unknown> = {}) => ({
    medicineId,
    enteredUnit: 'PACK',
    enteredQuantity: 3,
    ...over,
  });
  let poKeySeq = 0;
  const poKey = () => `po-${stamp}-${(poKeySeq += 1)}-key`;
  const postPo = (token: string, body: Record<string, unknown>, k: string | null = poKey()) => {
    const r = http().post(PO).set(as(token));
    if (k) r.set('Idempotency-Key', k);
    return r.send(body);
  };
  const create = (token: string, lines: unknown[], over: Record<string, unknown> = {}) =>
    postPo(token, { supplierId: supplier, lines, ...over });
  const made = async (lines?: unknown[], token = t.buyer) => {
    const m = await addMedicine();
    const res = await create(token, lines ?? [line(m.id)]);
    expect(res.status).toBe(201);
    return { po: res.body, medicine: m };
  };
  const action = (token: string, id: string, what: string) =>
    http().post(`${PO}/${id}/${what}`).set(as(token)).send({});
  const settings = (body: Record<string, unknown>) =>
    http().put('/pharmacy/stock/settings').set(as(t.admin)).send(body);
  const deliver = (
    token: string,
    id: string,
    lines: Array<Record<string, unknown>>,
    over: Record<string, unknown> = {},
    k: string | null = key('del'),
  ) => {
    const r = http().post(`${PO}/${id}/receive`).set(as(token));
    if (k) r.set('Idempotency-Key', k);
    return r.send({ supplierInvoiceNo: `INV-${tag()}`, receivedDate: TODAY, lines, ...over });
  };
  const dline = (poLineId: string, over: Record<string, unknown> = {}) => ({
    poLineId,
    batchNumber: `LOT${tag()}`,
    expiry: '12/2031',
    enteredUnit: 'PACK',
    enteredQuantity: 1,
    freeQuantity: 0,
    enteredPricePaise: 10_000,
    mrpPerPackPaise: 20_000,
    ...over,
  });
  const onHand = async (branch: string, medicineId: string) =>
    (
      await owner.pharmacyStockBatch.aggregate({
        where: { tenantId: A.tenant, branchId: branch, medicineId },
        _sum: { quantityOnHand: true },
      })
    )._sum.quantityOnHand ?? 0;
  const sent = async (lines?: unknown[]) => {
    const { po, medicine } = await made(lines);
    const res = await action(t.buyer, po.id, 'send');
    expect(res.body.status).toBe('SENT');
    return { po: res.body, medicine };
  };

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    app.get(AuthRedisService).setKeyPrefix(`po-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('POA');
    B = await kit.hospital('POB');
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
    const buyer = await kit.person(
      A,
      'by',
      [A.main],
      role(['pharmacy.stock.read', 'pharmacy.stock.receive']),
    );
    const adminEast = await kit.person(A, 'pae', [A.east], role(PHARMACY_ADMIN_PERMISSIONS));
    const pharmacist = await kit.person(A, 'ph', [A.main], role(PHARMACIST_PERMISSIONS));
    const readOnly = await kit.person(A, 'ro', [A.main], role(['pharmacy.stock.read']));
    const receptionist = await kit.person(A, 'rc', [A.main], role(['opd.patients.read']));
    const adminB = await kit.person(B, 'pab', [B.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const castA = await kit.cast(A);
    t = {
      admin: admin.token(A.main),
      buyer: buyer.token(A.main),
      adminEast: adminEast.token(A.east),
      pharmacist: pharmacist.token(A.main),
      readOnly: readOnly.token(A.main),
      receptionist: receptionist.token(A.main),
      nobody: castA.nobody,
      adminB: adminB.token(B.main),
    };
    supplier = await addSupplier();
    supplier2 = await addSupplier();
    supplierB = await addSupplier(t.adminB);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  describe('who may call', () => {
    const routes: Array<[string, string, 'manage' | 'approve']> = [
      ['get', PO, 'manage'],
      ['post', PO, 'manage'],
      ['get', `${PO}/abc123`, 'manage'],
      ['put', `${PO}/abc123`, 'manage'],
      ['post', `${PO}/abc123/send`, 'manage'],
      ['post', `${PO}/abc123/cancel`, 'manage'],
      ['post', `${PO}/abc123/close`, 'manage'],
      ['post', `${PO}/abc123/receive`, 'manage'],
      ['post', `${PO}/abc123/approve`, 'approve'],
      ['post', `${PO}/abc123/reject`, 'approve'],
      ['get', '/pharmacy/medicines/abc123/supplier-prices', 'manage'],
    ];
    const call = (method: string, url: string, token?: string) => {
      const r = (http() as unknown as Record<string, (u: string) => request.Test>)[method]!(url);
      if (token) r.set(as(token));
      return r.send(method === 'get' ? undefined : {});
    };

    it('no token is 401; nobody, a receptionist, a stock reader and a pharmacist (adjust, not receive) are 403 everywhere', async () => {
      for (const [method, url] of routes) {
        expect({ url, s: (await call(method, url)).status }).toEqual({ url, s: 401 });
        for (const token of [t.nobody, t.receptionist, t.readOnly, t.pharmacist]) {
          expect({ url, s: (await call(method, url, token)).status }).toEqual({ url, s: 403 });
        }
      }
    });

    it('approving and sending back need pharmacy.settings.write on top of the buying side', async () => {
      for (const [method, url, needs] of routes) {
        const buyer = (await call(method, url, t.buyer)).status;
        const admin = (await call(method, url, t.admin)).status;
        expect({ url, buyerForbidden: buyer === 403, adminForbidden: admin === 403 }).toEqual({
          url,
          buyerForbidden: needs === 'approve',
          adminForbidden: false,
        });
      }
    });
  });

  describe('creating an order', () => {
    it('makes a draft with the next number of the financial year and the units worked out', async () => {
      const m = await addMedicine();
      const res = await create(t.buyer, [
        line(m.id, { enteredUnit: 'BOX', enteredQuantity: 2, expectedPricePaise: 450_000 }),
      ]);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        status: 'DRAFT',
        branchId: A.main,
        supplier: { id: supplier },
        sentAt: null,
        orderedUnits: 100,
        receivedUnits: 0,
      });
      expect(res.body.number).toMatch(/^PO\/2026-27\/\d{5}$/);
      expect(res.body.lines[0]).toMatchObject({
        enteredUnit: 'BOX',
        enteredQuantity: 2,
        orderedUnits: 100,
        remainingUnits: 100,
        expectedPricePaise: 450_000,
        ordered: { boxes: 2, packs: 0, units: 0 },
      });
      const next = await create(t.buyer, [line(m.id)]);
      const n = (s: string) => Number(s.split('/').pop());
      expect(n(next.body.number)).toBe(n(res.body.number) + 1);
    });

    it('five orders at the same moment get five different numbers', async () => {
      const m = await addMedicine();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => create(t.buyer, [line(m.id)])),
      );
      expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
      expect(new Set(results.map((r) => r.body.number)).size).toBe(5);
    });

    it('refuses what cannot be ordered and creates nothing', async () => {
      const m = await addMedicine();
      const off = await addMedicine();
      await http().put(`/pharmacy/medicines/${off.id}`).set(as(t.admin)).send({ active: false });
      const before = await owner.pharmacyPurchaseOrder.count({ where: { tenantId: A.tenant } });
      const noBox = await addMedicine(t.admin, { packsPerBox: null });
      const refuse = async (body: Record<string, unknown>, status: number) => {
        const res = await postPo(t.buyer, body);
        expect({ status: res.status, reason: res.body.reason }).toMatchObject({ status });
        return res;
      };
      await refuse({ supplierId: 'nosuchsupplier', lines: [line(m.id)] }, 400);
      await refuse({ supplierId: supplierB, lines: [line(m.id)] }, 400); // another hospital's supplier
      await refuse({ supplierId: supplier, lines: [line('nosuchmedicine')] }, 400);
      expect((await refuse({ supplierId: supplier, lines: [line(off.id)] }, 409)).body.reason).toBe(
        'MEDICINE_INACTIVE',
      );
      await refuse({ supplierId: supplier, lines: [] }, 400);
      await refuse({ supplierId: supplier, lines: [line(m.id, { enteredQuantity: 0 })] }, 400);
      await refuse({ supplierId: supplier, lines: [line(m.id, { enteredQuantity: 1.5 })] }, 400);
      await refuse({ supplierId: supplier, lines: [line(m.id, { enteredUnit: 'CRATE' })] }, 400);
      await refuse(
        {
          supplierId: supplier,
          lines: [line(m.id, { enteredQuantity: 500_000, enteredUnit: 'BOX' })],
        },
        400,
      );
      await refuse({ supplierId: supplier, lines: [line(noBox.id, { enteredUnit: 'BOX' })] }, 400);
      await refuse({ supplierId: supplier, lines: [line(m.id, { expectedPricePaise: -1 })] }, 400);
      await refuse({ supplierId: supplier, lines: [line(m.id), line(m.id)] }, 400);
      await refuse({ supplierId: supplier, lines: [line(m.id)], note: 'x'.repeat(301) }, 400);
      await refuse({ supplierId: supplier, lines: [line(m.id)], expectedDate: '2026-02-31' }, 400);
      await refuse({ supplierId: supplier, lines: [line(m.id)], extra: 1 }, 400);
      expect(await owner.pharmacyPurchaseOrder.count({ where: { tenantId: A.tenant } })).toBe(
        before,
      );
      // a switched-off supplier
      const dead = await addSupplier();
      await http().put(`/pharmacy/suppliers/${dead}`).set(as(t.admin)).send({ active: false });
      expect((await postPo(t.buyer, { supplierId: dead, lines: [line(m.id)] })).body.reason).toBe(
        'SUPPLIER_INACTIVE',
      );
    });

    it('an order belongs to its branch: another branch and another hospital cannot see or touch it', async () => {
      const { po } = await made();
      for (const token of [t.adminEast, t.adminB]) {
        expect((await http().get(`${PO}/${po.id}`).set(as(token))).status).toBe(404);
        expect((await action(token, po.id, 'send')).status).toBe(404);
        expect((await action(token, po.id, 'cancel')).status).toBe(404);
        expect((await deliver(token, po.id, [dline('x')])).status).toBe(404);
        const list = await http().get(PO).set(as(token));
        expect((list.body.items as Array<{ id: string }>).map((i) => i.id)).not.toContain(po.id);
      }
      expect((await http().get(`${PO}/${po.id}`).set(as(t.buyer))).status).toBe(200);
      expect((await http().get(`${PO}/bad%20id!`).set(as(t.buyer))).status).toBe(400);
    });

    it('lists with filters and a search by number', async () => {
      const { po } = await made();
      const byNumber = await http()
        .get(PO)
        .set(as(t.buyer))
        .query({ q: po.number.slice(-5) });
      expect((byNumber.body.items as Array<{ id: string }>).map((i) => i.id)).toContain(po.id);
      expect((await http().get(PO).set(as(t.buyer)).query({ q: '%' })).body.total).toBe(0);
      const drafts = await http()
        .get(PO)
        .set(as(t.buyer))
        .query({ status: 'DRAFT', supplierId: supplier });
      expect(
        (drafts.body.items as Array<{ status: string }>).every((i) => i.status === 'DRAFT'),
      ).toBe(true);
      expect((await http().get(PO).set(as(t.buyer)).query({ status: 'NOPE' })).status).toBe(400);
    });
  });

  describe('changing a draft', () => {
    it('updates, adds and removes lines, and changes the supplier, note and date', async () => {
      const a = await addMedicine();
      const b = await addMedicine();
      const c = await addMedicine();
      const { po } = await made([line(a.id), line(b.id)]);
      const [la, lb] = po.lines as Array<{ id: string; medicineId: string }>;
      const res = await http()
        .put(`${PO}/${po.id}`)
        .set(as(t.buyer))
        .send({
          supplierId: supplier2,
          note: 'urgent',
          expectedDate: '2026-12-20',
          lines: [
            { lineId: la!.id, medicineId: a.id, enteredUnit: 'PACK', enteredQuantity: 7 }, // changed
            line(c.id, { enteredQuantity: 2 }), // new; the line of b is left out and so removed
          ],
        });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        supplier: { id: supplier2 },
        note: 'urgent',
        expectedDate: '2026-12-20',
      });
      expect(
        res.body.lines.map((l: { medicineId: string; orderedUnits: number }) => [
          l.medicineId,
          l.orderedUnits,
        ]),
      ).toEqual([
        [a.id, 70],
        [c.id, 20],
      ]);
      expect(lb).toBeTruthy();
      // the removed medicine can be put back as a new line
      const back = await http()
        .put(`${PO}/${po.id}`)
        .set(as(t.buyer))
        .send({
          supplierId: supplier2,
          lines: res.body.lines
            .map((l: { id: string; medicineId: string }) => ({
              lineId: l.id,
              medicineId: l.medicineId,
              enteredUnit: 'PACK',
              enteredQuantity: 1,
            }))
            .concat([line(b.id)]),
        });
      expect(back.status).toBe(200);
      expect(back.body.lines).toHaveLength(3);
    });

    it('refuses a line of another order, the same line twice, and a change once the order is sent', async () => {
      const a = await addMedicine();
      const { po } = await made([line(a.id)]);
      const other = await made();
      const body = (lineId: string) => ({
        supplierId: supplier,
        lines: [{ lineId, medicineId: a.id, enteredUnit: 'PACK', enteredQuantity: 1 }],
      });
      expect(
        (await http().put(`${PO}/${po.id}`).set(as(t.buyer)).send(body(other.po.lines[0].id)))
          .status,
      ).toBe(400);
      expect(
        (
          await http()
            .put(`${PO}/${po.id}`)
            .set(as(t.buyer))
            .send({
              supplierId: supplier,
              lines: [body(po.lines[0].id).lines[0], body(po.lines[0].id).lines[0]],
            })
        ).status,
      ).toBe(400);
      await action(t.buyer, po.id, 'send');
      const late = await http().put(`${PO}/${po.id}`).set(as(t.buyer)).send(body(po.lines[0].id));
      expect(late.status).toBe(409);
      expect(late.body.reason).toBe('NOT_A_DRAFT');
    });
  });

  describe('settings: approval and the number format', () => {
    afterEach(async () => {
      await settings({ poRequiresApproval: false, poNumberFormat: 'PO/{FY}/{SEQ}' });
    });

    it('approval is off by default; with it on, send waits for an approver; the approver can approve or send back', async () => {
      expect((await http().get('/pharmacy/stock/settings').set(as(t.admin))).body).toMatchObject({
        poRequiresApproval: false,
        poNumberFormat: 'PO/{FY}/{SEQ}',
        poNumberFormatDefault: 'PO/{FY}/{SEQ}',
      });
      expect((await settings({ poRequiresApproval: true })).body.poRequiresApproval).toBe(true);
      const { po } = await made();
      const waiting = await action(t.buyer, po.id, 'send');
      expect(waiting.body).toMatchObject({ status: 'PENDING_APPROVAL', sentAt: null });
      expect((await action(t.buyer, po.id, 'send')).body.status).toBe('PENDING_APPROVAL'); // a double click
      expect((await action(t.buyer, po.id, 'approve')).status).toBe(403);
      const back = await action(t.admin, po.id, 'reject');
      expect(back.body.status).toBe('DRAFT');
      await action(t.buyer, po.id, 'send');
      const ok = await action(t.admin, po.id, 'approve');
      expect(ok.body).toMatchObject({ status: 'SENT' });
      expect(ok.body.approvedAt).toBeTruthy();
      expect(ok.body.sentAt).toBeTruthy();
      expect((await action(t.admin, po.id, 'approve')).body.status).toBe('SENT'); // twice does nothing more
      expect((await action(t.admin, po.id, 'reject')).status).toBe(409);
    });

    it('an order that is not waiting cannot be approved, and a draft can be cancelled while waiting', async () => {
      const { po } = await made();
      expect((await action(t.admin, po.id, 'approve')).status).toBe(409);
      expect((await action(t.admin, po.id, 'reject')).status).toBe(409);
      await settings({ poRequiresApproval: true });
      await action(t.buyer, po.id, 'send');
      expect((await action(t.buyer, po.id, 'cancel')).body.status).toBe('CANCELLED');
    });

    it('the number follows the hospital format, and a format that cannot number is refused', async () => {
      expect((await settings({ poNumberFormat: 'ORD-{SEQ:3}/{FY}' })).body.poNumberFormat).toBe(
        'ORD-{SEQ:3}/{FY}',
      );
      const first = await made();
      expect(first.po.number).toMatch(/^ORD-\d{3,}\/2026-27$/);
      for (const bad of [
        '',
        'PO',
        'PO/{FY}',
        'PO/{SEQ}/{SEQ}',
        'PO/{YEAR}/{SEQ}',
        'PO {SEQ}',
        'PO/{SEQ:9}',
        'PO/{SEQ',
        'x'.repeat(41) + '{SEQ}',
        7,
        null,
      ]) {
        const res = await settings({ poNumberFormat: bad });
        expect({ bad, status: res.status }).toEqual({ bad, status: 400 });
      }
      expect((await settings({ poRequiresApproval: 'yes' })).status).toBe(400);
      expect(
        (
          await http()
            .put('/pharmacy/stock/settings')
            .set(as(t.buyer))
            .send({ poRequiresApproval: true })
        ).status,
      ).toBe(403);
    });
  });

  describe('sending, cancelling and closing', () => {
    it('sends a draft once, and a sent order cannot go back to a draft', async () => {
      const { po } = await made();
      const res = await action(t.buyer, po.id, 'send');
      expect(res.body.status).toBe('SENT');
      expect(res.body.sentAt).toBeTruthy();
      expect((await action(t.buyer, po.id, 'send')).body.status).toBe('SENT');
      expect((await action(t.admin, po.id, 'reject')).status).toBe(409);
    });

    it('cancels a draft or a sent order, once; a cancelled order does nothing more', async () => {
      const { po } = await made();
      expect((await action(t.buyer, po.id, 'cancel')).body.status).toBe('CANCELLED');
      expect((await action(t.buyer, po.id, 'cancel')).body.status).toBe('CANCELLED');
      expect((await action(t.buyer, po.id, 'send')).status).toBe(409);
      const s = await sent();
      expect((await action(t.buyer, s.po.id, 'cancel')).body.status).toBe('CANCELLED');
      const res = await deliver(t.buyer, s.po.id, [dline(s.po.lines[0].id)]);
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('NOT_OPEN_FOR_RECEIPT');
    });
  });

  describe('receiving against an order', () => {
    it('takes partial deliveries, links them to the order lines, and finishes the order when all is in', async () => {
      const a = await addMedicine();
      const b = await addMedicine();
      const { po } = await sent([
        line(a.id, { enteredQuantity: 3 }),
        line(b.id, { enteredQuantity: 2 }),
      ]);
      const [la, lb] = po.lines as Array<{ id: string }>;
      // first delivery: 2 of the 3 packs of A
      const first = await deliver(t.buyer, po.id, [
        dline(la!.id, { enteredQuantity: 2, batchNumber: 'A-ONE' }),
      ]);
      expect(first.status).toBe(201);
      expect(first.body.replay).toBe(false);
      expect(first.body.order).toMatchObject({
        status: 'PART_RECEIVED',
        orderedUnits: 50,
        receivedUnits: 20,
      });
      expect(first.body.order.lines[0]).toMatchObject({
        receivedUnits: 20,
        remainingUnits: 10,
        remaining: { packs: 1 },
      });
      expect(first.body.order.receipts).toHaveLength(1);
      expect(await onHand(A.main, a.id)).toBe(20);
      // second delivery: the last pack of A in another batch, and both packs of B (one of them free)
      const second = await deliver(t.buyer, po.id, [
        dline(la!.id, { enteredQuantity: 1, batchNumber: 'A-TWO' }),
        dline(lb!.id, { enteredQuantity: 1, freeQuantity: 1, batchNumber: 'B-ONE' }),
      ]);
      expect(second.status).toBe(201);
      expect(second.body.order).toMatchObject({ status: 'RECEIVED', receivedUnits: 50 });
      expect(second.body.order.receipts).toHaveLength(2);
      expect(await onHand(A.main, a.id)).toBe(30);
      expect(await onHand(A.main, b.id)).toBe(20);
      // the goods receipts are the ordinary ones
      const receipts = await http().get('/pharmacy/stock/receipts').set(as(t.buyer));
      expect((receipts.body.items as Array<{ id: string }>).map((r) => r.id)).toEqual(
        expect.arrayContaining([first.body.receiptId, second.body.receiptId]),
      );
      // a finished order takes no more
      const more = await deliver(t.buyer, po.id, [dline(la!.id)]);
      expect(more.status).toBe(409);
      expect(more.body.reason).toBe('NOT_OPEN_FOR_RECEIPT');
    });

    it('refuses more than was ordered (free units count) and posts nothing', async () => {
      const a = await addMedicine();
      const { po } = await sent([line(a.id, { enteredQuantity: 2 })]);
      const lineId = po.lines[0].id;
      const over = await deliver(t.buyer, po.id, [
        dline(lineId, { enteredQuantity: 2, freeQuantity: 1 }),
      ]);
      expect(over.status).toBe(409);
      expect(over.body).toMatchObject({
        reason: 'OVER_RECEIPT',
        field: 'lines.0.enteredQuantity',
        remainingUnits: 20,
      });
      // two lines for the same order line that together are too much
      const split = await deliver(t.buyer, po.id, [
        dline(lineId, { enteredQuantity: 2 }),
        dline(lineId, { enteredQuantity: 1 }),
      ]);
      expect(split.status).toBe(409);
      expect(await onHand(A.main, a.id)).toBe(0);
      expect(
        await owner.pharmacyPoReceiptLine.count({
          where: { tenantId: A.tenant, poLineId: lineId },
        }),
      ).toBe(0);
      const ok = await deliver(t.buyer, po.id, [dline(lineId, { enteredQuantity: 1 })]);
      expect(ok.status).toBe(201);
      const rest = await deliver(t.buyer, po.id, [dline(lineId, { enteredQuantity: 1 })]);
      expect(rest.body.order.status).toBe('RECEIVED');
    });

    it("needs an open order, the order's own lines, and the ordinary receipt rules", async () => {
      const a = await addMedicine();
      const { po } = await made([line(a.id)]);
      const draft = await deliver(t.buyer, po.id, [dline(po.lines[0].id)]);
      expect(draft.status).toBe(409);
      expect(draft.body.reason).toBe('NOT_OPEN_FOR_RECEIPT');
      await action(t.buyer, po.id, 'send');
      const lineId = po.lines[0].id;
      const other = await sent();
      expect((await deliver(t.buyer, po.id, [dline(other.po.lines[0].id)])).status).toBe(400); // a line of another order
      expect((await deliver(t.buyer, po.id, [dline('nosuchline')])).status).toBe(400);
      expect((await deliver(t.buyer, po.id, [])).status).toBe(400);
      expect((await deliver(t.buyer, po.id, [dline(lineId, { expiry: 'tomorrow' })])).status).toBe(
        400,
      );
      expect((await deliver(t.buyer, po.id, [dline(lineId, { mrpPerPackPaise: 0 })])).status).toBe(
        400,
      );
      expect((await deliver(t.buyer, po.id, [dline(lineId, { expiry: '12/2025' })])).status).toBe(
        409,
      ); // expired stock
      expect(
        (await deliver(t.buyer, po.id, [dline(lineId)], { supplierInvoiceNo: '' })).status,
      ).toBe(400);
      expect((await deliver(t.buyer, po.id, [dline(lineId)], {}, null)).status).toBe(400); // a key is needed
      expect((await deliver(t.buyer, po.id, [{ ...dline(lineId), medicineId: 'x' }])).status).toBe(
        400,
      );
      expect(await onHand(A.main, a.id)).toBe(0);
    });

    it('is safe to repeat: the same key takes the delivery once; the same invoice number twice is refused', async () => {
      const a = await addMedicine();
      const { po } = await sent([line(a.id, { enteredQuantity: 4 })]);
      const lineId = po.lines[0].id;
      const k = key('del');
      const body = {
        supplierInvoiceNo: `INV-${tag()}`,
        receivedDate: TODAY,
        lines: [dline(lineId, { batchNumber: 'ONCE1' })],
      };
      const first = await http()
        .post(`${PO}/${po.id}/receive`)
        .set(as(t.buyer))
        .set('Idempotency-Key', k)
        .send(body);
      const second = await http()
        .post(`${PO}/${po.id}/receive`)
        .set(as(t.buyer))
        .set('Idempotency-Key', k)
        .send(body);
      expect([first.status, second.status]).toEqual([201, 201]);
      expect(second.body.replay).toBe(true);
      expect(second.body.receiptId).toBe(first.body.receiptId);
      expect(await onHand(A.main, a.id)).toBe(10);
      expect(
        await owner.pharmacyPoReceiptLine.count({
          where: { tenantId: A.tenant, poLineId: lineId },
        }),
      ).toBe(1);
      const dup = await deliver(t.buyer, po.id, [dline(lineId)], {
        supplierInvoiceNo: body.supplierInvoiceNo,
      });
      expect(dup.status).toBe(409);
      expect(dup.body.reason).toBe('DUPLICATE_INVOICE');
      expect(await onHand(A.main, a.id)).toBe(10);
    });

    it('two deliveries at the same moment that together are too much: one is taken, one is told', async () => {
      const a = await addMedicine();
      const { po } = await sent([line(a.id, { enteredQuantity: 1 })]);
      const lineId = po.lines[0].id;
      const [x, y] = await Promise.all([
        deliver(t.buyer, po.id, [dline(lineId)]),
        deliver(t.admin, po.id, [dline(lineId)]),
      ]);
      expect([x.status, y.status].sort()).toEqual([201, 409]);
      expect(await onHand(A.main, a.id)).toBe(10);
      expect(
        await owner.pharmacyPoReceiptLine.count({
          where: { tenantId: A.tenant, poLineId: lineId },
        }),
      ).toBe(1);
    });

    it('a partly delivered order cannot be cancelled but can be closed short; a closed order takes no more', async () => {
      const a = await addMedicine();
      const { po } = await sent([line(a.id, { enteredQuantity: 3 })]);
      const lineId = po.lines[0].id;
      expect((await action(t.buyer, po.id, 'close')).status).toBe(409); // nothing delivered yet
      await deliver(t.buyer, po.id, [dline(lineId)]);
      const cancel = await action(t.buyer, po.id, 'cancel');
      expect(cancel.status).toBe(409);
      const closed = await action(t.buyer, po.id, 'close');
      expect(closed.body.status).toBe('RECEIVED');
      expect(closed.body.lines[0]).toMatchObject({ receivedUnits: 10, remainingUnits: 20 });
      expect((await action(t.buyer, po.id, 'close')).body.status).toBe('RECEIVED');
      expect((await deliver(t.buyer, po.id, [dline(lineId)])).status).toBe(409);
    });
  });

  describe('database rules', () => {
    it('refuses illegal status moves and edits of lines and orders that are no longer drafts, even for the owner login', async () => {
      const { po } = await sent();
      await expect(
        owner.pharmacyPurchaseOrder.update({
          where: { id: po.id },
          data: { status: 'DRAFT', sentBy: null, sentAt: null },
        }),
      ).rejects.toThrow(/status cannot move/);
      await expect(
        owner.pharmacyPurchaseOrder.update({ where: { id: po.id }, data: { note: 'edited' } }),
      ).rejects.toThrow(/only a draft/);
      await expect(
        owner.pharmacyPurchaseOrderLine.update({
          where: { id: po.lines[0].id },
          data: { enteredQuantity: 99, orderedUnits: 990 },
        }),
      ).rejects.toThrow(/only while the order is a draft/);
      await expect(
        owner.pharmacyPurchaseOrder.update({ where: { id: po.id }, data: { number: 'CHANGED' } }),
      ).rejects.toThrow(/never change/);
      const cancelled = await owner.pharmacyPurchaseOrder.update({
        where: { id: po.id },
        data: {
          status: 'CANCELLED',
          cancelledBy:
            po.createdBy ??
            (await owner.user.findFirstOrThrow({ where: { tenantId: A.tenant } })).id,
          cancelledAt: new Date(),
        },
      });
      expect(cancelled.status).toBe('CANCELLED');
      await expect(
        owner.pharmacyPurchaseOrder.update({ where: { id: po.id }, data: { status: 'SENT' } }),
      ).rejects.toThrow();
    });
  });

  describe('supplier price history', () => {
    it('lists what each supplier charged for a medicine, newest first, from the goods receipts', async () => {
      const m = await addMedicine();
      const receive = (supplierId: string, price: number, date: string, batch: string) =>
        http()
          .post('/pharmacy/stock/receipts')
          .set(as(t.admin))
          .set('Idempotency-Key', key('grn'))
          .send({
            supplierId,
            supplierInvoiceNo: `INV-${tag()}`,
            receivedDate: date,
            lines: [
              {
                medicineId: m.id,
                batchNumber: batch,
                expiry: '12/2031',
                enteredUnit: 'PACK',
                enteredQuantity: 2,
                freeQuantity: 0,
                enteredPricePaise: price,
                mrpPerPackPaise: 20_000,
              },
            ],
          });
      expect((await receive(supplier, 9_000, '2026-11-01', 'H1')).status).toBe(201);
      expect((await receive(supplier2, 8_500, '2026-11-20', 'H2')).status).toBe(201);
      expect((await receive(supplier, 9_500, '2026-12-01', 'H3')).status).toBe(201);
      const res = await http().get(`/pharmacy/medicines/${m.id}/supplier-prices`).set(as(t.buyer));
      expect(res.status).toBe(200);
      expect(res.body.medicine.id).toBe(m.id);
      expect(
        res.body.items.map((i: { receivedDate: string; costPerPackPaise: number }) => [
          i.receivedDate,
          i.costPerPackPaise,
        ]),
      ).toEqual([
        ['2026-12-01', 9_500],
        ['2026-11-20', 8_500],
        ['2026-11-01', 9_000],
      ]);
      expect(res.body.items[0].supplier).toMatchObject({ id: supplier });
      const only = await http()
        .get(`/pharmacy/medicines/${m.id}/supplier-prices`)
        .set(as(t.buyer))
        .query({ supplierId: supplier2 });
      expect(only.body.items).toHaveLength(1);
      expect(
        (await http().get(`/pharmacy/medicines/nosuchmedicine/supplier-prices`).set(as(t.buyer)))
          .status,
      ).toBe(404);
      expect(
        (await http().get(`/pharmacy/medicines/${m.id}/supplier-prices`).set(as(t.adminB))).status,
      ).toBe(404);
      expect(
        (
          await http()
            .get(`/pharmacy/medicines/${m.id}/supplier-prices`)
            .set(as(t.buyer))
            .query({ supplierId: 'bad id!' })
        ).status,
      ).toBe(400);
    });
  });

  describe('audit', () => {
    it('holds counts and words only', async () => {
      const m = await addMedicine(t.admin, { name: `Secretname ${tag()}` });
      const { po } = await made([line(m.id)]);
      await action(t.buyer, po.id, 'send');
      await deliver(t.buyer, po.id, [dline(po.lines[0].id, { enteredQuantity: 1 })]);
      const rows = await owner.auditLog.findMany({
        where: { tenantId: A.tenant, entityType: 'pharmacy_purchase_orders', entityId: po.id },
      });
      expect(rows.map((r) => r.action).sort()).toEqual(
        ['PHARMACY_PO_CREATE', 'PHARMACY_PO_RECEIVE', 'PHARMACY_PO_STATUS'].sort(),
      );
      expect(JSON.stringify(rows)).not.toMatch(/Secretname|urgent/);
    });
  });

  describe('hardening: creating an order is safe to repeat', () => {
    it('the same key and request answers the same order; another request with that key is refused; a missing or odd key is a 400', async () => {
      const m = await addMedicine();
      const k = poKey();
      const body = { supplierId: supplier, lines: [line(m.id)] };
      const first = await postPo(t.buyer, body, k);
      expect(first.status).toBe(201);
      expect(first.body.replay).toBe(false);
      const again = await postPo(t.buyer, body, k);
      expect(again.status).toBe(201);
      expect(again.body).toMatchObject({
        replay: true,
        id: first.body.id,
        number: first.body.number,
      });
      expect(
        await owner.pharmacyPurchaseOrder.count({
          where: { tenantId: A.tenant, idempotencyKey: k },
        }),
      ).toBe(1);
      const other = await postPo(t.buyer, { ...body, note: 'changed after the first call' }, k);
      expect(other.status).toBe(409);
      expect(other.body.reason).toBe('IDEMPOTENCY_KEY_REUSED');
      const none = await postPo(t.buyer, body, null);
      expect([none.status, none.body.reason]).toEqual([400, 'KEY_REQUIRED']);
      const odd = await postPo(t.buyer, body, 'a b');
      expect([odd.status, odd.body.reason]).toEqual([400, 'KEY_INVALID']);
      // the key can also travel in the body
      const inBody = await http()
        .post(PO)
        .set(as(t.buyer))
        .send({ ...body, idempotencyKey: poKey() });
      expect(inBody.status).toBe(201);
    });

    it('two identical requests at the same moment make one order', async () => {
      const m = await addMedicine();
      const k = poKey();
      const body = { supplierId: supplier, lines: [line(m.id)] };
      const [a, b] = await Promise.all([postPo(t.buyer, body, k), postPo(t.buyer, body, k)]);
      expect([a.status, b.status]).toEqual([201, 201]);
      expect(a.body.id).toBe(b.body.id);
      expect([a.body.replay, b.body.replay].sort()).toEqual([false, true]);
      expect(
        await owner.pharmacyPurchaseOrder.count({
          where: { tenantId: A.tenant, idempotencyKey: k },
        }),
      ).toBe(1);
    });

    it('another branch cannot replay or take over the key', async () => {
      const m = await addMedicine();
      const k = poKey();
      const body = { supplierId: supplier, lines: [line(m.id)] };
      expect((await postPo(t.buyer, body, k)).status).toBe(201);
      const east = await postPo(t.adminEast, body, k);
      expect(east.status).toBe(409);
      expect(east.body.reason).toBe('IDEMPOTENCY_KEY_REUSED');
    });
  });
});
