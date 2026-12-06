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

/** Pharmacy P4(b): write-off, expired disposal, supplier returns and the stock audit over HTTP (hospigo_test). */
describe('Pharmacy stock actions (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let A: KitHospital;
  let B: KitHospital;
  let t: Record<
    'adminMain' | 'adminEast' | 'pharmacist' | 'readOnly' | 'nobody' | 'adminB',
    string
  >;
  let supplierA: string;
  let adminUserId: string;
  let seq = 0;
  const stamp = Date.now().toString(36).toUpperCase();
  const tag = () => `${stamp}${(seq += 1)}`;
  const key = (p = 'k') => `${p}-${tag()}-key`;
  const http = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  const addMedicine = async () =>
    (
      await http()
        .post('/pharmacy/medicines')
        .set(as(t.adminMain))
        .send({
          code: `SA${tag()}`,
          name: `Actions medicine ${tag()}`,
          unitsPerPack: 10,
          packsPerBox: 5,
        })
    ).body as { id: string };

  /** Packs received into the main branch; returns the batch id. */
  const stock = async (
    medicineId: string,
    packs: number,
    expiry = '12/2031',
    receivedDate = TODAY,
  ) => {
    const batchNumber = `LOT${tag()}`;
    const res = await http()
      .post('/pharmacy/stock/receipts')
      .set(as(t.adminMain))
      .set('Idempotency-Key', key('grn'))
      .send({
        supplierId: supplierA,
        supplierInvoiceNo: `INV-${tag()}`,
        receivedDate,
        lines: [
          {
            medicineId,
            batchNumber,
            expiry,
            enteredUnit: 'PACK',
            enteredQuantity: packs,
            freeQuantity: 0,
            enteredPricePaise: 10_000,
            mrpPerPackPaise: 20_000,
          },
        ],
      });
    expect(res.status).toBe(201);
    const batch = await owner.pharmacyStockBatch.findFirstOrThrow({
      where: { tenantId: A.tenant, branchId: A.main, medicineId, batchNumber },
    });
    return batch.id;
  };
  const onHand = async (batchId: string) =>
    (await owner.pharmacyStockBatch.findFirstOrThrow({ where: { id: batchId } })).quantityOnHand;
  const movements = (batchId: string) =>
    owner.pharmacyStockMovement.findMany({ where: { batchId }, orderBy: { createdAt: 'asc' } });

  const post = (url: string, token: string, body: unknown, k: string | null = key('a')) => {
    const r = http().post(url).set(as(token));
    if (k) r.set('Idempotency-Key', k);
    return r.send(body as object);
  };
  const writeOff = (
    batchId: string,
    quantityUnits: number,
    reason = 'Damaged',
    token = t.adminMain,
  ) => post('/pharmacy/stock/write-offs', token, { batchId, quantityUnits, reason });
  const startAudit = (token = t.adminMain, body: object = {}) =>
    http().post('/pharmacy/stock/audits').set(as(token)).send(body);
  const count = (
    token: string,
    id: string,
    lines: Array<{ lineId: string; countedUnits: number }>,
  ) => http().put(`/pharmacy/stock/audits/${id}/counts`).set(as(token)).send({ lines });
  const approve = (token: string, id: string) =>
    http().post(`/pharmacy/stock/audits/${id}/approve`).set(as(token)).send();
  const cancel = (token: string, id: string) =>
    http().post(`/pharmacy/stock/audits/${id}/cancel`).set(as(token)).send();
  const closeOpenAudit = async () => {
    await owner.pharmacyStockAudit.updateMany({
      where: { tenantId: A.tenant, branchId: A.main, status: 'OPEN' },
      data: { status: 'CANCELLED', cancelledBy: adminUserId, cancelledAt: new Date() },
    });
  };

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    app.get(AuthRedisService).setKeyPrefix(`stock-actions-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('SAA');
    B = await kit.hospital('SAB');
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
    const adminMain = await kit.person(A, 'am', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const adminEast = await kit.person(A, 'ae', [A.east], role(PHARMACY_ADMIN_PERMISSIONS));
    const pharmacist = await kit.person(A, 'ph', [A.main], role(PHARMACIST_PERMISSIONS));
    const readOnly = await kit.person(A, 'ro', [A.main], role(['pharmacy.stock.read']));
    const adminB = await kit.person(B, 'ab', [B.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const castA = await kit.cast(A);
    t = {
      adminMain: adminMain.token(A.main),
      adminEast: adminEast.token(A.east),
      pharmacist: pharmacist.token(A.main),
      readOnly: readOnly.token(A.main),
      nobody: castA.nobody,
      adminB: adminB.token(B.main),
    };
    adminUserId = adminMain.id;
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
      ['post', '/pharmacy/stock/write-offs'],
      ['post', '/pharmacy/stock/disposals'],
      ['post', '/pharmacy/stock/supplier-returns'],
      ['get', '/pharmacy/stock/supplier-returns'],
      ['get', '/pharmacy/stock/supplier-returns/abc123'],
      ['post', '/pharmacy/stock/audits'],
      ['get', '/pharmacy/stock/audits'],
      ['get', '/pharmacy/stock/audits/abc123'],
      ['put', '/pharmacy/stock/audits/abc123/counts'],
      ['post', '/pharmacy/stock/audits/abc123/approve'],
      ['post', '/pharmacy/stock/audits/abc123/cancel'],
    ];
    const call = (method: string, url: string, token?: string) => {
      const r = (http() as unknown as Record<string, (u: string) => request.Test>)[method]!(url);
      if (token) r.set(as(token));
      return r.send(method === 'get' ? undefined : {});
    };

    it('no token is 401; nobody and a stock reader are 403 on every route', async () => {
      for (const [method, url] of routes) {
        expect({ url, s: (await call(method, url)).status }).toEqual({ url, s: 401 });
        for (const token of [t.nobody, t.readOnly]) {
          expect({ url, s: (await call(method, url, token)).status }).toEqual({ url, s: 403 });
        }
      }
    });

    it('the pharmacist (adjust, no writeoff, no audit) may count but not write off, return or approve', async () => {
      for (const [method, url] of routes.slice(0, 5)) {
        expect({ url, s: (await call(method, url, t.pharmacist)).status }).toEqual({ url, s: 403 });
      }
      for (const url of [
        '/pharmacy/stock/audits/abc123/approve',
        '/pharmacy/stock/audits/abc123/cancel',
      ]) {
        expect((await call('post', url, t.pharmacist)).status).toBe(403);
      }
      expect((await call('get', '/pharmacy/stock/audits', t.pharmacist)).status).toBe(200);
      expect((await call('get', '/pharmacy/stock/audits/abc123', t.pharmacist)).status).toBe(404);
      expect((await call('put', '/pharmacy/stock/audits/abc123/counts', t.pharmacist)).status).toBe(
        400,
      );
    });
  });

  describe('write-off', () => {
    it('takes units out of one batch, with a reason, a movement, an audit row and a notice', async () => {
      const m = await addMedicine();
      const batch = await stock(m.id, 3); // 30 units
      const res = await writeOff(batch, 4, 'Dropped on the floor');
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ replay: false, quantityAfter: 26 });
      expect(await onHand(batch)).toBe(26);
      const last = (await movements(batch)).at(-1)!;
      expect(last).toMatchObject({
        movementType: 'WRITE_OFF',
        quantityDelta: -4,
        reason: 'Dropped on the floor',
      });
      const notice = await owner.pharmacyNotice.findFirst({
        where: { tenantId: A.tenant, kind: 'STOCK_WRITE_OFF', referenceId: batch },
      });
      expect(notice).toMatchObject({ branchId: A.main });
      const audit = await owner.auditLog.findFirst({
        where: { tenantId: A.tenant, entityId: batch, action: 'PHARMACY_STOCK_WRITE_OFF' },
      });
      expect(JSON.stringify(audit?.metadata)).not.toMatch(/floor/); // words of the reason are not in the audit
    });

    it('needs a reason and a whole positive number, and never goes below zero', async () => {
      const m = await addMedicine();
      const batch = await stock(m.id, 1);
      const bad = async (b: Record<string, unknown>, status: number) => {
        const res = await post('/pharmacy/stock/write-offs', t.adminMain, { batchId: batch, ...b });
        expect({ b, s: res.status }).toEqual({ b, s: status });
        return res;
      };
      await bad({ quantityUnits: 1 }, 400); // no reason
      await bad({ quantityUnits: 1, reason: '   ' }, 400);
      await bad({ quantityUnits: 0, reason: 'x' }, 400);
      await bad({ quantityUnits: 1.5, reason: 'x' }, 400);
      await bad({ quantityUnits: 1, reason: 'x', extra: 1 }, 400);
      expect((await bad({ quantityUnits: 11, reason: 'x' }, 409)).body.reason).toBe(
        'INSUFFICIENT_STOCK',
      );
      expect(await onHand(batch)).toBe(10);
      expect(
        (
          await post(
            '/pharmacy/stock/write-offs',
            t.adminMain,
            { batchId: batch, quantityUnits: 1, reason: 'x' },
            null,
          )
        ).status,
      ).toBe(400);
    });

    it('is safe to repeat, and another branch or hospital cannot touch the batch', async () => {
      const m = await addMedicine();
      const batch = await stock(m.id, 2);
      const k = key('wo');
      const body = { batchId: batch, quantityUnits: 3, reason: 'Broken' };
      const first = await post('/pharmacy/stock/write-offs', t.adminMain, body, k);
      const again = await post('/pharmacy/stock/write-offs', t.adminMain, body, k);
      expect([first.status, again.status]).toEqual([201, 201]);
      expect(again.body.replay).toBe(true);
      expect(await onHand(batch)).toBe(17);
      expect(
        (await post('/pharmacy/stock/write-offs', t.adminMain, { ...body, quantityUnits: 4 }, k))
          .status,
      ).toBe(409);
      expect((await writeOff(batch, 1, 'x', t.adminEast)).status).toBe(404);
      expect((await writeOff(batch, 1, 'x', t.adminB)).status).toBe(404);
      expect(await onHand(batch)).toBe(17);
    });
  });

  describe('disposal of expired stock', () => {
    /** An expired batch holding 20 units: received on an earlier day (the clock is set back), then the clock returns. */
    const expiredBatch = async () => {
      const m = await addMedicine();
      clock.set(new Date('2026-06-01T06:00:00Z'));
      try {
        const batch = await stock(m.id, 2, '09/2026', '2026-06-01');
        return { batch };
      } finally {
        clock.set(NOW);
      }
    };

    it('refuses a batch that has not expired', async () => {
      const m = await addMedicine();
      const batch = await stock(m.id, 1);
      const res = await post('/pharmacy/stock/disposals', t.adminMain, { batchId: batch });
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('NOT_EXPIRED');
      expect(await onHand(batch)).toBe(10);
    });

    it('takes all that is left (or a part) of an expired batch, as an EXPIRED movement', async () => {
      const { batch } = await expiredBatch();
      const part = await post('/pharmacy/stock/disposals', t.adminMain, {
        batchId: batch,
        quantityUnits: 5,
      });
      expect(part.status).toBe(201);
      expect(part.body.quantityAfter).toBe(15);
      const rest = await post('/pharmacy/stock/disposals', t.adminMain, { batchId: batch });
      expect(rest.body).toMatchObject({ quantityAfter: 0, replay: false });
      const kinds = (await movements(batch)).map((x) => [x.movementType, x.quantityDelta]);
      expect(kinds.slice(-2)).toEqual([
        ['EXPIRED', -5],
        ['EXPIRED', -15],
      ]);
      expect(
        (await post('/pharmacy/stock/disposals', t.adminMain, { batchId: batch })).body.reason,
      ).toBe('NOTHING_TO_DISPOSE');
      expect(
        await owner.pharmacyNotice.count({
          where: { tenantId: A.tenant, kind: 'STOCK_DISPOSAL', referenceId: batch },
        }),
      ).toBe(2);
    });

    it('a repeat with the same key answers the same movement and takes nothing more', async () => {
      const { batch } = await expiredBatch();
      const k = key('disp');
      const first = await post('/pharmacy/stock/disposals', t.adminMain, { batchId: batch }, k);
      const again = await post('/pharmacy/stock/disposals', t.adminMain, { batchId: batch }, k);
      expect([first.status, again.status]).toEqual([201, 201]);
      expect(again.body.replay).toBe(true);
      expect(again.body.movementId).toBe(first.body.movementId);
      expect(await onHand(batch)).toBe(0);
    });
  });

  describe('supplier returns', () => {
    it('returns batches to a supplier as SUPPLIER_RETURN movements and keeps the reasons', async () => {
      const m1 = await addMedicine();
      const m2 = await addMedicine();
      const b1 = await stock(m1.id, 2);
      const b2 = await stock(m2.id, 2);
      const res = await post('/pharmacy/stock/supplier-returns', t.adminMain, {
        supplierId: supplierA,
        creditNoteNo: 'CN-77',
        lines: [
          { batchId: b1, quantityUnits: 5, reason: 'Wrong strength' },
          { batchId: b2, quantityUnits: 20, reason: 'Short expiry' },
        ],
      });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        replay: false,
        creditNoteNo: 'CN-77',
        unitsReturned: 25,
        supplier: { id: supplierA },
      });
      expect(res.body.lines.map((l: { reason: string }) => l.reason)).toEqual([
        'Wrong strength',
        'Short expiry',
      ]);
      expect(await onHand(b1)).toBe(15);
      expect(await onHand(b2)).toBe(0);
      const mv = (await movements(b1)).at(-1)!;
      expect(mv).toMatchObject({
        movementType: 'SUPPLIER_RETURN',
        quantityDelta: -5,
        referenceType: 'SUPPLIER_RETURN',
        referenceId: res.body.id,
      });
      expect(
        await owner.pharmacyNotice.count({
          where: { tenantId: A.tenant, kind: 'SUPPLIER_RETURN', referenceId: res.body.id },
        }),
      ).toBe(1);
      const one = await http()
        .get(`/pharmacy/stock/supplier-returns/${res.body.id}`)
        .set(as(t.adminMain));
      expect(one.status).toBe(200);
      expect(one.body.lines).toHaveLength(2);
      const list = await http().get('/pharmacy/stock/supplier-returns').set(as(t.adminMain));
      expect(list.body.items.map((r: { id: string }) => r.id)).toContain(res.body.id);
      // the other branch and the other hospital do not see it
      expect(
        (await http().get(`/pharmacy/stock/supplier-returns/${res.body.id}`).set(as(t.adminEast)))
          .status,
      ).toBe(404);
      expect(
        (await http().get(`/pharmacy/stock/supplier-returns/${res.body.id}`).set(as(t.adminB)))
          .status,
      ).toBe(404);
      const other = await http().get('/pharmacy/stock/supplier-returns').set(as(t.adminEast));
      expect(other.body.items.map((r: { id: string }) => r.id)).not.toContain(res.body.id);
    });

    it('is all or nothing: one line that cannot be returned stops the whole return', async () => {
      const m1 = await addMedicine();
      const m2 = await addMedicine();
      const b1 = await stock(m1.id, 2);
      const b2 = await stock(m2.id, 1);
      const before = await owner.pharmacySupplierReturn.count({ where: { tenantId: A.tenant } });
      const res = await post('/pharmacy/stock/supplier-returns', t.adminMain, {
        supplierId: supplierA,
        lines: [
          { batchId: b1, quantityUnits: 5, reason: 'x' },
          { batchId: b2, quantityUnits: 11, reason: 'y' },
        ],
      });
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('INSUFFICIENT_STOCK');
      expect(res.body.field).toBe('lines.1.quantityUnits');
      expect(await onHand(b1)).toBe(20);
      expect(await onHand(b2)).toBe(10);
      expect(await owner.pharmacySupplierReturn.count({ where: { tenantId: A.tenant } })).toBe(
        before,
      );
    });

    it('refuses bad input: no lines, no reason, same batch twice, unknown supplier, foreign batch', async () => {
      const m = await addMedicine();
      const b = await stock(m.id, 2);
      const bad = async (body: Record<string, unknown>, status: number) => {
        const res = await post('/pharmacy/stock/supplier-returns', t.adminMain, body);
        expect({ s: res.status, f: res.body.field }).toMatchObject({ s: status });
        return res;
      };
      await bad({ supplierId: supplierA, lines: [] }, 400);
      await bad({ supplierId: supplierA, lines: [{ batchId: b, quantityUnits: 1 }] }, 400);
      await bad(
        {
          supplierId: supplierA,
          lines: [
            { batchId: b, quantityUnits: 1, reason: 'a' },
            { batchId: b, quantityUnits: 1, reason: 'b' },
          ],
        },
        400,
      );
      await bad(
        { supplierId: 'nosuchsupplier', lines: [{ batchId: b, quantityUnits: 1, reason: 'a' }] },
        400,
      );
      const foreignSupplier = (
        await http()
          .post('/pharmacy/suppliers')
          .set(as(t.adminB))
          .send({ code: `F${tag()}`, name: 'Foreign' })
      ).body.id;
      await bad(
        { supplierId: foreignSupplier, lines: [{ batchId: b, quantityUnits: 1, reason: 'a' }] },
        400,
      );
      // a batch of the other branch of the same hospital is not found either
      const east = await post('/pharmacy/stock/supplier-returns', t.adminEast, {
        supplierId: supplierA,
        lines: [{ batchId: b, quantityUnits: 1, reason: 'a' }],
      });
      expect(east.status).toBe(400);
      expect(await onHand(b)).toBe(20);
    });

    it('is safe to repeat; the same key for a different return is refused', async () => {
      const m = await addMedicine();
      const b = await stock(m.id, 2);
      const k = key('ret');
      const body = {
        supplierId: supplierA,
        lines: [{ batchId: b, quantityUnits: 4, reason: 'Recall' }],
      };
      const first = await post('/pharmacy/stock/supplier-returns', t.adminMain, body, k);
      const again = await post('/pharmacy/stock/supplier-returns', t.adminMain, body, k);
      expect([first.status, again.status]).toEqual([201, 201]);
      expect(again.body).toMatchObject({ replay: true, id: first.body.id });
      expect(await onHand(b)).toBe(16);
      const other = await post(
        '/pharmacy/stock/supplier-returns',
        t.adminMain,
        { ...body, lines: [{ batchId: b, quantityUnits: 5, reason: 'Recall' }] },
        k,
      );
      expect(other.status).toBe(409);
      expect(other.body.reason).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await onHand(b)).toBe(16);
    });
  });

  describe('stock audit', () => {
    afterEach(closeOpenAudit);

    /** Starts an audit of the given medicines only (so other tests' stock stays out of it). */
    const audit = async (medicineIds: string[]) => {
      const res = await startAudit(t.adminMain, { medicineIds });
      expect(res.status).toBe(201);
      return res.body as {
        id: string;
        status: string;
        lines: Array<{ id: string; batchNumber: string; systemUnits: number; medicineId: string }>;
      };
    };

    it('starts with a count sheet of the batches that hold stock; only one is open at a time', async () => {
      const m = await addMedicine();
      const empty = await addMedicine();
      const b = await stock(m.id, 2);
      await owner.pharmacyStockBatch.create({
        data: {
          tenantId: A.tenant,
          branchId: A.main,
          medicineId: empty.id,
          batchNumber: `EMPTY${tag()}`,
          expiryDate: new Date('2031-12-31T00:00:00.000Z'),
          unitsPerPack: 10,
          packsPerBox: 5,
          costPerPackPaise: 100,
          mrpPerPackPaise: 20_000,
        },
      });
      const a = await audit([m.id, empty.id]);
      expect(a).toMatchObject({ status: 'OPEN', lineCount: 1, countedCount: 0 });
      expect(a.lines[0]).toMatchObject({ systemUnits: 20, countedUnits: null });
      const second = await startAudit();
      expect(second.status).toBe(409);
      expect(second.body.reason).toBe('AUDIT_ALREADY_OPEN');
      expect(second.body.auditId).toBe(a.id);
      expect(b).toBeTruthy();
      // the other branch has its own
      const east = await startAudit(t.adminEast);
      expect(east.status).toBe(409); // east holds no stock
      expect(east.body.reason).toBe('NOTHING_TO_COUNT');
    });

    it('two people starting at the same moment: one audit, not two', async () => {
      const m = await addMedicine();
      await stock(m.id, 1);
      const both = await Promise.all([
        startAudit(t.adminMain, { medicineIds: [m.id] }),
        startAudit(t.adminMain, { medicineIds: [m.id] }),
      ]);
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(
        await owner.pharmacyStockAudit.count({
          where: { tenantId: A.tenant, branchId: A.main, status: 'OPEN' },
        }),
      ).toBe(1);
    });

    it('counts are kept per line, can be changed while open, and refuse bad input', async () => {
      const m = await addMedicine();
      await stock(m.id, 2);
      const a = await audit([m.id]);
      const line = a.lines[0]!.id;
      expect((await count(t.pharmacist, a.id, [{ lineId: line, countedUnits: 17 }])).status).toBe(
        200,
      );
      const changed = await count(t.pharmacist, a.id, [{ lineId: line, countedUnits: 18 }]);
      expect(changed.body.lines[0]).toMatchObject({ countedUnits: 18, difference: -2 });
      expect(changed.body).toMatchObject({ countedCount: 1, differenceLines: 1 });
      for (const lines of [
        [],
        [{ lineId: line, countedUnits: -1 }],
        [{ lineId: line, countedUnits: 1.5 }],
      ]) {
        expect((await count(t.pharmacist, a.id, lines)).status).toBe(400);
      }
      expect(
        (await count(t.pharmacist, a.id, [{ lineId: 'nosuchline', countedUnits: 1 }])).status,
      ).toBe(400);
      // another branch or hospital cannot count
      expect((await count(t.adminEast, a.id, [{ lineId: line, countedUnits: 1 }])).status).toBe(
        404,
      );
      expect((await count(t.adminB, a.id, [{ lineId: line, countedUnits: 1 }])).status).toBe(404);
      expect(
        (await owner.pharmacyStockAuditLine.findFirstOrThrow({ where: { id: line } })).countedUnits,
      ).toBe(18);
    });

    it('approving posts only the differences, as adjustments, and tells the branch', async () => {
      const m = await addMedicine();
      const b1 = await stock(m.id, 2); // 20
      const b2 = await stock(m.id, 2, '10/2032'); // 20
      const b3 = await stock(m.id, 2, '11/2032'); // 20, left uncounted
      const a = await audit([m.id]);
      const byBatch = new Map(
        (await owner.pharmacyStockAuditLine.findMany({ where: { auditId: a.id } })).map((l) => [
          l.batchId,
          l.id,
        ]),
      );
      await count(t.adminMain, a.id, [
        { lineId: byBatch.get(b1)!, countedUnits: 17 }, // minus 3
        { lineId: byBatch.get(b2)!, countedUnits: 20 }, // no difference
      ]);
      expect((await approve(t.pharmacist, a.id)).status).toBe(403);
      const done = await approve(t.adminMain, a.id);
      expect(done.status).toBe(200);
      expect(done.body).toMatchObject({
        status: 'APPROVED',
        linesChanged: 1,
        unitsPlus: 0,
        unitsMinus: 3,
      });
      expect(await onHand(b1)).toBe(17);
      expect(await onHand(b2)).toBe(20);
      expect(await onHand(b3)).toBe(20);
      const mv = (await movements(b1)).at(-1)!;
      expect(mv).toMatchObject({
        movementType: 'ADJUSTMENT',
        quantityDelta: -3,
        referenceType: 'STOCK_AUDIT',
        referenceId: a.id,
      });
      expect((await movements(b2)).filter((x) => x.movementType === 'ADJUSTMENT')).toHaveLength(0);
      expect(
        await owner.pharmacyNotice.count({
          where: { tenantId: A.tenant, kind: 'STOCK_AUDIT', referenceId: a.id },
        }),
      ).toBe(1);
      // finished: counts, cancel and a new approval change nothing
      expect(
        (await count(t.adminMain, a.id, [{ lineId: byBatch.get(b1)!, countedUnits: 1 }])).status,
      ).toBe(409);
      expect((await cancel(t.adminMain, a.id)).status).toBe(409);
      const twice = await approve(t.adminMain, a.id);
      expect(twice.status).toBe(200);
      expect(twice.body.status).toBe('APPROVED');
      expect(await onHand(b1)).toBe(17);
      expect((await movements(b1)).filter((x) => x.movementType === 'ADJUSTMENT')).toHaveLength(1);
      // and a new audit may start
      expect((await startAudit(t.adminMain, { medicineIds: [m.id] })).status).toBe(201);
    });

    it('a sale made BEFORE the count is typed is not taken off twice (the H1 case)', async () => {
      const m = await addMedicine();
      const b = await stock(m.id, 2); // 20
      const a = await audit([m.id]);
      expect((await writeOff(b, 5, 'Sold meanwhile')).status).toBe(201); // 15 now
      const lineId = a.lines[0]!.id;
      // the shelf really holds 15: counted 15 against the 15 the system holds now, no difference
      await count(t.adminMain, a.id, [{ lineId, countedUnits: 15 }]);
      const view = await http().get(`/pharmacy/stock/audits/${a.id}`).set(as(t.adminMain));
      expect(view.body.lines[0]).toMatchObject({
        systemUnits: 20,
        countSystemQuantity: 15,
        countedUnits: 15,
        difference: 0,
        movedSince: false,
      });
      expect(view.body).toMatchObject({ differenceLines: 0, movedCount: 0 });
      const done = await approve(t.adminMain, a.id);
      expect(done.status).toBe(200);
      expect(done.body).toMatchObject({ status: 'APPROVED', linesChanged: 0 });
      expect(await onHand(b)).toBe(15); // not 10
      expect((await movements(b)).filter((x) => x.movementType === 'ADJUSTMENT')).toHaveLength(0);
    });

    it('a count that differs posts exactly that difference from the stored quantity', async () => {
      const m = await addMedicine();
      const b = await stock(m.id, 2); // 20
      const a = await audit([m.id]);
      await writeOff(b, 5, 'Sold meanwhile'); // 15
      await count(t.adminMain, a.id, [{ lineId: a.lines[0]!.id, countedUnits: 13 }]); // 2 missing
      expect((await approve(t.adminMain, a.id)).status).toBe(200);
      expect(await onHand(b)).toBe(13);
      expect((await movements(b)).at(-1)).toMatchObject({
        movementType: 'ADJUSTMENT',
        quantityDelta: -2,
      });
    });

    it('a sale AFTER the count blocks that line until it is counted again; a recount then approves', async () => {
      const m = await addMedicine();
      const b = await stock(m.id, 2); // 20
      const a = await audit([m.id]);
      const lineId = a.lines[0]!.id;
      await count(t.adminMain, a.id, [{ lineId, countedUnits: 18 }]); // snapshot 20
      expect((await writeOff(b, 5, 'Sold after the count')).status).toBe(201); // 15 now
      const view = await http().get(`/pharmacy/stock/audits/${a.id}`).set(as(t.adminMain));
      expect(view.body.lines[0]).toMatchObject({ movedSince: true, countSystemQuantity: 20 });
      expect(view.body.movedCount).toBe(1);
      const refused = await approve(t.adminMain, a.id);
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({
        reason: 'STOCK_MOVED_SINCE_COUNT',
        field: 'lines.0.countedUnits',
      });
      expect(await onHand(b)).toBe(15); // nothing posted
      expect(
        (await owner.pharmacyStockAudit.findFirstOrThrow({ where: { id: a.id } })).status,
      ).toBe('OPEN');
      // recount (the same number is fine: it stores a new snapshot), then approve
      await count(t.adminMain, a.id, [{ lineId, countedUnits: 13 }]);
      const again = await http().get(`/pharmacy/stock/audits/${a.id}`).set(as(t.adminMain));
      expect(again.body.lines[0]).toMatchObject({ movedSince: false, countSystemQuantity: 15 });
      expect((await approve(t.adminMain, a.id)).status).toBe(200);
      expect(await onHand(b)).toBe(13);
    });

    it('posts nothing for any line while one line is moved, and counting the same number again clears it', async () => {
      const m1 = await addMedicine();
      const m2 = await addMedicine();
      const b1 = await stock(m1.id, 2);
      const b2 = await stock(m2.id, 2);
      const a = await audit([m1.id, m2.id]);
      const lines = await owner.pharmacyStockAuditLine.findMany({ where: { auditId: a.id } });
      const l1 = lines.find((l) => l.batchId === b1)!.id;
      const l2 = lines.find((l) => l.batchId === b2)!.id;
      await count(t.adminMain, a.id, [
        { lineId: l1, countedUnits: 25 }, // plus 5, fine
        { lineId: l2, countedUnits: 20 }, // no difference
      ]);
      await writeOff(b2, 18, 'Gone after the count'); // 2 left: moved
      const res = await approve(t.adminMain, a.id);
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('STOCK_MOVED_SINCE_COUNT');
      expect(await onHand(b1)).toBe(20); // the plus of the other line was not posted
      expect(await onHand(b2)).toBe(2);
      // counting the moved line again, even with the number it had, stores the new snapshot
      await count(t.adminMain, a.id, [{ lineId: l2, countedUnits: 2 }]);
      expect((await approve(t.adminMain, a.id)).status).toBe(200);
      expect(await onHand(b1)).toBe(25);
      expect(await onHand(b2)).toBe(2);
    });

    it('refuses to approve an audit with nothing counted, and it stays open', async () => {
      const m = await addMedicine();
      await stock(m.id, 1);
      const a = await audit([m.id]);
      const res = await approve(t.adminMain, a.id);
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('NOTHING_COUNTED');
      expect(
        (await owner.pharmacyStockAudit.findFirstOrThrow({ where: { id: a.id } })).status,
      ).toBe('OPEN');
    });

    it('two approvals at the same moment post the differences once', async () => {
      const m = await addMedicine();
      const b = await stock(m.id, 2);
      const a = await audit([m.id]);
      await count(t.adminMain, a.id, [{ lineId: a.lines[0]!.id, countedUnits: 14 }]);
      const both = await Promise.all([approve(t.adminMain, a.id), approve(t.adminMain, a.id)]);
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      expect(await onHand(b)).toBe(14);
      expect((await movements(b)).filter((x) => x.movementType === 'ADJUSTMENT')).toHaveLength(1);
      expect(
        await owner.pharmacyNotice.count({
          where: { tenantId: A.tenant, kind: 'STOCK_AUDIT', referenceId: a.id },
        }),
      ).toBe(1);
    });

    it('cancelling changes no stock; a cancelled audit cannot be approved or counted', async () => {
      const m = await addMedicine();
      const b = await stock(m.id, 2);
      const a = await audit([m.id]);
      await count(t.adminMain, a.id, [{ lineId: a.lines[0]!.id, countedUnits: 1 }]);
      expect((await cancel(t.adminEast, a.id)).status).toBe(404);
      const done = await cancel(t.adminMain, a.id);
      expect(done.status).toBe(200);
      expect(done.body.status).toBe('CANCELLED');
      expect(await onHand(b)).toBe(20);
      expect((await approve(t.adminMain, a.id)).status).toBe(409);
      expect(
        (await count(t.adminMain, a.id, [{ lineId: a.lines[0]!.id, countedUnits: 2 }])).status,
      ).toBe(409);
      expect((await cancel(t.adminMain, a.id)).body.status).toBe('CANCELLED');
    });

    it('lists and shows audits of this branch only', async () => {
      const m = await addMedicine();
      await stock(m.id, 1);
      const a = await audit([m.id]);
      const list = await http().get('/pharmacy/stock/audits').set(as(t.adminMain));
      expect(list.body.items.map((x: { id: string }) => x.id)).toContain(a.id);
      expect(
        (await http().get('/pharmacy/stock/audits').set(as(t.adminEast))).body.items.map(
          (x: { id: string }) => x.id,
        ),
      ).not.toContain(a.id);
      expect((await http().get(`/pharmacy/stock/audits/${a.id}`).set(as(t.adminB))).status).toBe(
        404,
      );
      expect((await http().get('/pharmacy/stock/audits?page=0').set(as(t.adminMain))).status).toBe(
        200,
      );
    });

    it('the list holds summaries only (no lines), with the counts; the lines come with one audit', async () => {
      const m = await addMedicine();
      await stock(m.id, 1);
      const a = await audit([m.id]);
      await count(t.adminMain, a.id, [{ lineId: a.lines[0]!.id, countedUnits: 9 }]);
      const list = await http().get('/pharmacy/stock/audits').set(as(t.adminMain));
      const row = list.body.items.find((x: { id: string }) => x.id === a.id);
      expect(row).toMatchObject({
        lineCount: 1,
        countedCount: 1,
        differenceLines: 1,
        status: 'OPEN',
      });
      expect(row).not.toHaveProperty('lines');
      const one = await http().get(`/pharmacy/stock/audits/${a.id}`).set(as(t.adminMain));
      expect(one.body.lines).toHaveLength(1);
    });

    it('starts for a selection: a name or code search, a form, a letter range; an empty selection is refused', async () => {
      const tagText = tag();
      const make = async (name: string, form: string) =>
        (
          await http()
            .post('/pharmacy/medicines')
            .set(as(t.adminMain))
            .send({
              code: `SEL${tag()}`,
              name: `${name} ${tagText}`,
              form,
              unitsPerPack: 10,
              packsPerBox: 5,
            })
        ).body as { id: string };
      const alpha = await make('Alpha', 'Tablet');
      const delta = await make('Delta', 'Syrup');
      const zeta = await make('Zeta', 'Tablet');
      for (const m of [alpha, delta, zeta]) await stock(m.id, 1);
      const startWith = async (body: object) => {
        const res = await startAudit(t.adminMain, body);
        const ids =
          res.status === 201
            ? [...new Set(res.body.lines.map((l: { medicineId: string }) => l.medicineId))]
            : [];
        if (res.status === 201) await cancel(t.adminMain, res.body.id);
        return { status: res.status, ids };
      };
      expect(await startWith({ q: tagText, letterFrom: 'A', letterTo: 'D' })).toEqual({
        status: 201,
        ids: expect.arrayContaining([alpha.id, delta.id]),
      });
      const byLetters = await startWith({ q: tagText, letterFrom: 'A', letterTo: 'D' });
      expect(byLetters.ids).not.toContain(zeta.id);
      const byForm = await startWith({ q: tagText, category: 'tablet' });
      expect(byForm.ids.sort()).toEqual([alpha.id, zeta.id].sort());
      const one = await startWith({ q: `Delta ${tagText}` });
      expect(one.ids).toEqual([delta.id]);
      const none = await startAudit(t.adminMain, { q: `nosuchmedicine${tagText}` });
      expect(none.status).toBe(409);
      expect(none.body.reason).toBe('NOTHING_TO_COUNT');
      expect((await startAudit(t.adminMain, { letterFrom: '1' })).status).toBe(400);
      expect((await startAudit(t.adminMain, { letterTo: 'C' })).status).toBe(400);
    });
  });

  describe('a correction of one batch', () => {
    it('now tells the branch (a notice) as well', async () => {
      const m = await addMedicine();
      const b = await stock(m.id, 1);
      const res = await post(`/pharmacy/stock/batches/${b}/adjust`, t.adminMain, {
        delta: -2,
        reason: 'Count correction',
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: b, quantityUnits: 8 });
      const notices = await owner.pharmacyNotice.findMany({
        where: { tenantId: A.tenant, kind: 'STOCK_ADJUSTMENT', referenceId: b },
      });
      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatchObject({
        branchId: A.main,
        referenceType: 'pharmacy_stock_batches',
      });
      expect(notices[0]!.details).toEqual({ units: 2, plus: false });
      // a refused correction writes no notice
      const refused = await post(`/pharmacy/stock/batches/${b}/adjust`, t.adminMain, {
        delta: -99,
        reason: 'Too much',
      });
      expect(refused.status).toBe(409);
      expect(
        await owner.pharmacyNotice.count({
          where: { tenantId: A.tenant, kind: 'STOCK_ADJUSTMENT', referenceId: b },
        }),
      ).toBe(1);
    });
  });

  describe('review fix: a sale between the read and the save of a count', () => {
    it('is caught later as "moved", whichever of the two wins; stock is never taken off twice', async () => {
      const outcomes = new Set<string>();
      for (let round = 0; round < 6; round += 1) {
        const m = await addMedicine();
        const b = await stock(m.id, 2); // 20
        const started = await startAudit(t.adminMain, { medicineIds: [m.id] });
        expect(started.status).toBe(201);
        const lineId = started.body.lines[0].id as string;
        // the count is typed (counted 18) at the same moment as a sale of 5
        const [saved, sale] = await Promise.all([
          count(t.adminMain, started.body.id, [{ lineId, countedUnits: 18 }]),
          writeOff(b, 5, 'Sold at the same moment'),
        ]);
        expect([saved.status, sale.status]).toEqual([200, 201]);
        const view = await http()
          .get(`/pharmacy/stock/audits/${started.body.id}`)
          .set(as(t.adminMain));
        const line = view.body.lines[0];
        expect(await onHand(b)).toBe(15);
        const approved = await approve(t.adminMain, started.body.id);
        if (line.countSystemQuantity === 20) {
          // the count was read before the sale: the batch has moved since, so the line must be counted again
          outcomes.add('read-before-sale');
          expect(line.movedSince).toBe(true);
          expect([approved.status, approved.body.reason]).toEqual([409, 'STOCK_MOVED_SINCE_COUNT']);
          expect(await onHand(b)).toBe(15); // nothing was posted
        } else {
          // the count was read after the sale: 18 counted against 15 held, a difference of +3
          outcomes.add('read-after-sale');
          expect(line.countSystemQuantity).toBe(15);
          expect(approved.status).toBe(200);
          expect(await onHand(b)).toBe(18);
        }
        await closeOpenAudit();
      }
      expect(outcomes.size).toBeGreaterThanOrEqual(1);
    }, 120_000);
  });
});
