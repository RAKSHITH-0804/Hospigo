import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { AuthRedisService } from '../auth/auth-redis.service';
import { plusDays } from './engine/stock-fixture';
import { PHARMACIST_PERMISSIONS, PHARMACY_ADMIN_PERMISSIONS } from './pharmacy-roles';
import { PHARMACY_MODULE_CODE } from './pharmacy-stock.config';

prepareTestEnv();
process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';

// 20:00 UTC on 4 Dec is already 5 Dec 01:30 in Asia/Kolkata: the hospital day is the 5th.
const NOW = new Date('2026-12-04T20:00:00Z');
const TODAY = '2026-12-05';

/** Pharmacy P1-4a: the stock routes over HTTP (hospigo_test). */
describe('Pharmacy stock routes (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let A: KitHospital;
  let B: KitHospital;
  let t: Record<'readOnly' | 'pharmacist' | 'admin' | 'receptionist' | 'nobody' | 'adminB', string>;
  let supplier: string;
  let supplierB: string;
  let seq = 0;
  const http = () => request(app.getHttpServer());
  const tag = () => `${Date.now().toString(36)}${(seq += 1)}`.toUpperCase();
  const key = (p = 'k') => `${p}-${tag()}-key`;
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  const addMedicine = async (token: string, body: Record<string, unknown> = {}) =>
    (
      await http()
        .post('/pharmacy/medicines')
        .set(as(token))
        .send({ code: `ST${tag()}`, name: `Stock medicine ${tag()}`, ...body })
    ).body as { id: string; code: string; name: string };

  const line = (medicineId: string, over: Record<string, unknown> = {}) => ({
    medicineId,
    batchNumber: `LOT${tag()}`,
    expiry: '12/2030',
    enteredUnit: 'BOX',
    enteredQuantity: 4,
    freeQuantity: 0,
    enteredPricePaise: 100_000,
    mrpPerPackPaise: 20_000,
    ...over,
  });
  const receiptBody = (lines: unknown[], over: Record<string, unknown> = {}) => ({
    supplierId: supplier,
    supplierInvoiceNo: `INV-${tag()}`,
    receivedDate: TODAY,
    lines,
    ...over,
  });
  const receive = (token: string, body: Record<string, unknown>, k: string | null = key('grn')) => {
    const r = http().post('/pharmacy/stock/receipts').set(as(token));
    if (k) r.set('Idempotency-Key', k);
    return r.send(body);
  };
  const batchesOf = async (token: string, query: Record<string, string>) =>
    (await http().get('/pharmacy/stock/batches').set(as(token)).query(query)).body;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    app.get(AuthRedisService).setKeyPrefix(`pharm-stock-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('STA');
    B = await kit.hospital('STB');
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
    const role = (permissions: readonly string[]) => ({ permissions, scope: 'BRANCH' as const });
    const readOnly = await kit.person(A, 'ro', [A.main], role(['pharmacy.stock.read']));
    const pharmacist = await kit.person(A, 'ph', [A.main], role(PHARMACIST_PERMISSIONS));
    const admin = await kit.person(A, 'pa', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const receptionist = await kit.person(A, 'rc', [A.main], role(['opd.patients.read']));
    const castA = await kit.cast(A);
    const adminB = await kit.person(B, 'pab', [B.main], role(PHARMACY_ADMIN_PERMISSIONS));
    t = {
      readOnly: readOnly.token(A.main),
      pharmacist: pharmacist.token(A.main),
      admin: admin.token(A.main),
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
    supplierB = (
      await http()
        .post('/pharmacy/suppliers')
        .set(as(t.adminB))
        .send({ code: `S${tag()}`, name: 'Supplier B' })
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  // ------------------------------------------------------------------------------------------ who may call
  describe('who may call', () => {
    const routes: Array<[string, string, string]> = [
      ['get', '/pharmacy/stock/settings', 'read'],
      ['put', '/pharmacy/stock/settings', 'settings'],
      ['get', '/pharmacy/stock/overview', 'read'],
      ['get', '/pharmacy/stock/batches', 'read'],
      ['get', '/pharmacy/stock/batches/abc123', 'read'],
      ['post', '/pharmacy/stock/batches/abc123/adjust', 'adjust'],
      ['post', '/pharmacy/stock/receipts/preview', 'receive'],
      ['post', '/pharmacy/stock/receipts', 'receive'],
      ['get', '/pharmacy/stock/receipts', 'receive'],
      ['get', '/pharmacy/stock/receipts/abc123', 'receive'],
    ];
    const call = (method: string, url: string, token?: string) => {
      const r = (http() as unknown as Record<string, (u: string) => request.Test>)[method]!(url);
      if (token) r.set(as(token));
      return r.send(method === 'get' ? undefined : {});
    };

    it('refuses every route with no token (401)', async () => {
      for (const [method, url] of routes) {
        expect({ url, status: (await call(method, url)).status }).toEqual({ url, status: 401 });
      }
    });

    it('a person with no Pharmacy role and a receptionist are refused everywhere (403)', async () => {
      for (const token of [t.nobody, t.receptionist]) {
        for (const [method, url] of routes) {
          expect({ url, status: (await call(method, url, token)).status }).toEqual({
            url,
            status: 403,
          });
        }
      }
    });

    it('each route needs its own permission', async () => {
      const allowed: Record<string, string[]> = {
        readOnly: ['read'],
        pharmacist: ['read', 'adjust'],
        admin: ['read', 'receive', 'adjust', 'settings'],
      };
      for (const [who, perms] of Object.entries(allowed)) {
        for (const [method, url, needs] of routes) {
          const status = (await call(method, url, t[who as keyof typeof t])).status;
          const ok = perms.includes(needs);
          expect({ who, url, forbidden: status === 403 }).toEqual({ who, url, forbidden: !ok });
        }
      }
    });

    it('an unsafe id is refused (400)', async () => {
      const res = await http().get('/pharmacy/stock/batches/a%20b;c').set(as(t.admin));
      expect(res.status).toBe(400);
    });
  });

  // ------------------------------------------------------------------------------------------ receiving
  describe('receiving goods', () => {
    it('preview: a box of 7 strips at Rs 1000, 4 boxes = exactly Rs 4000, 280 units, a strip costs 14286 paise', async () => {
      const med = await addMedicine(t.admin, { unitsPerPack: 10, packsPerBox: 7 });
      const res = await http()
        .post('/pharmacy/stock/receipts/preview')
        .set(as(t.admin))
        .send({ lines: [line(med.id)] });
      expect(res.status).toBe(200);
      expect(res.body.totalPaise).toBe(400_000);
      expect(res.body.lines[0]).toMatchObject({
        quantityUnits: 280,
        lineTotalPaise: 400_000,
        costPerPackPaise: 14_286,
        breakdown: { boxes: 4, packs: 0, units: 0 },
        expiryDate: '2030-12-31',
        warnings: { mrpBelowCost: false, batchExists: false },
      });
      const stockBefore = await batchesOf(t.admin, { medicineId: med.id, filter: 'all' });
      expect(stockBefore.total).toBe(0);
    });

    it('preview warns when the MRP is below the cost, and when the batch exists with another MRP or expiry', async () => {
      const med = await addMedicine(t.admin, { unitsPerPack: 10, packsPerBox: 7 });
      const l = line(med.id);
      await receive(t.admin, receiptBody([l]));
      const res = await http()
        .post('/pharmacy/stock/receipts/preview')
        .set(as(t.admin))
        .send({ lines: [{ ...l, mrpPerPackPaise: 100, expiry: '11/2030' }] });
      expect(res.body.lines[0].warnings).toMatchObject({
        mrpBelowCost: true,
        batchExists: true,
        expiryDiffersFromBatch: true,
        mrpDiffersFromBatch: true,
      });
    });

    it('receives, shows the batch with its breakdown and history, and a repeat with the same key adds nothing', async () => {
      const med = await addMedicine(t.admin, { unitsPerPack: 15, packsPerBox: 10 });
      const body = receiptBody([
        line(med.id, { enteredUnit: 'PACK', enteredQuantity: 50, enteredPricePaise: 1_000 }),
      ]);
      const k = key('grn');
      const first = await receive(t.admin, body, k);
      expect(first.status).toBe(201);
      expect(first.body).toMatchObject({ replay: false, totalPaise: 50_000 });
      expect(first.body.lines[0]).toMatchObject({
        quantityUnits: 750,
        packsPerBox: 10,
        unitsPerPack: 15,
      });
      const again = await receive(t.admin, body, k);
      expect(again.status).toBe(201);
      expect(again.body).toMatchObject({ replay: true, id: first.body.id });
      const list = await batchesOf(t.admin, { medicineId: med.id });
      expect(list.total).toBe(1);
      // 750 tablets, 15 per strip, 10 strips per box = 5 boxes, 0 strips, 0 tablets
      expect(list.items[0]).toMatchObject({
        quantityUnits: 750,
        breakdown: { boxes: 5, packs: 0, units: 0 },
        expiryDate: '2030-12-31',
        status: 'OK',
      });
      const detail = await http()
        .get(`/pharmacy/stock/batches/${list.items[0].id}`)
        .set(as(t.admin));
      expect(detail.body.movements).toHaveLength(1);
      expect(detail.body.movements[0]).toMatchObject({
        type: 'PURCHASE',
        quantityDelta: 750,
        quantityAfter: 750,
      });
    });

    it('the key may travel in the body; no key at all is refused; the same key for other content is refused', async () => {
      const med = await addMedicine(t.admin);
      const noKey = await receive(
        t.admin,
        receiptBody([line(med.id, { enteredUnit: 'PACK' })]),
        null,
      );
      expect(noKey.status).toBe(400);
      expect(noKey.body).toMatchObject({
        code: 'PHARMACY_INVALID',
        field: 'idempotencyKey',
        reason: 'KEY_REQUIRED',
      });
      const k = key('body');
      const body = receiptBody([line(med.id, { enteredUnit: 'PACK' })], { idempotencyKey: k });
      expect((await receive(t.admin, body, null)).status).toBe(201);
      const other = { ...body, note: 'a different receipt' };
      const reused = await receive(t.admin, other, null);
      expect(reused.status).toBe(409);
      expect(reused.body).toMatchObject({
        code: 'PHARMACY_CONFLICT',
        reason: 'IDEMPOTENCY_KEY_REUSED',
      });
    });

    it('free goods add stock and no cost; MM/YYYY becomes the last day of the month; a cost of Rs 0 is accepted', async () => {
      const med = await addMedicine(t.admin, { unitsPerPack: 10, packsPerBox: 7 });
      const res = await receive(
        t.admin,
        receiptBody([line(med.id, { enteredQuantity: 4, freeQuantity: 1, expiry: '02/2028' })]),
      );
      expect(res.status).toBe(201);
      expect(res.body.totalPaise).toBe(400_000);
      expect(res.body.lines[0]).toMatchObject({
        paidUnits: 280,
        freeUnits: 70,
        quantityUnits: 350,
        expiryDate: '2028-02-29',
      });
      const free = await receive(
        t.admin,
        receiptBody([line(med.id, { enteredQuantity: 0, freeQuantity: 2, enteredPricePaise: 0 })]),
      );
      expect(free.status).toBe(201);
      expect(free.body.totalPaise).toBe(0);
    });

    it('refuses the same supplier invoice twice in a financial year (any case); April starts a new year', async () => {
      const med = await addMedicine(t.admin);
      const invoice = `DUP/${tag()}`;
      const mk = (over: Record<string, unknown>) =>
        receiptBody([line(med.id, { enteredUnit: 'PACK', enteredQuantity: 1 })], {
          supplierInvoiceNo: invoice,
          ...over,
        });
      expect((await receive(t.admin, mk({}))).status).toBe(201);
      const dup = await receive(t.admin, mk({ supplierInvoiceNo: invoice.toLowerCase() }));
      expect(dup.status).toBe(409);
      expect(dup.body).toMatchObject({ reason: 'DUPLICATE_INVOICE', field: 'supplierInvoiceNo' });
      // the hospital day is 5 Dec 2026, so April 2027 is in the future: the next-year rule is covered in the engine spec
    });

    it('the same invoice sent twice at the same moment makes one receipt; the same key twice at once adds stock once', async () => {
      const med = await addMedicine(t.admin, { unitsPerPack: 10 });
      const invoice = `RACE-${tag()}`;
      const l = line(med.id, { enteredUnit: 'PACK', enteredQuantity: 3 });
      const two = await Promise.all([
        receive(t.admin, receiptBody([l], { supplierInvoiceNo: invoice })),
        receive(
          t.admin,
          receiptBody([line(med.id, { enteredUnit: 'PACK' })], { supplierInvoiceNo: invoice }),
        ),
      ]);
      expect(two.map((r) => r.status).sort()).toEqual([201, 409]);
      const same = key('same');
      const body = receiptBody([line(med.id, { enteredUnit: 'PACK', enteredQuantity: 2 })]);
      const both = await Promise.all([receive(t.admin, body, same), receive(t.admin, body, same)]);
      expect(both.every((r) => r.status === 201 || r.status === 409)).toBe(true);
      expect(both.filter((r) => r.status === 201 && r.body.replay === false)).toHaveLength(1);
      const stock = await batchesOf(t.admin, { medicineId: med.id, filter: 'all' });
      const units = (stock.items as Array<{ quantityUnits: number }>).reduce(
        (n, b) => n + b.quantityUnits,
        0,
      );
      expect(units).toBe(3 * 10 + 2 * 10 + 0); // one invoice of 3 packs (the loser wrote nothing) and one of 2
    });

    it('a different MRP for an existing batch is refused (409) with the line; a different cost is fine', async () => {
      const med = await addMedicine(t.admin);
      const l = line(med.id, { enteredUnit: 'PACK', enteredQuantity: 1 });
      await receive(t.admin, receiptBody([l]));
      const mrp = await receive(t.admin, receiptBody([{ ...l, mrpPerPackPaise: 99_999 }]));
      expect(mrp.status).toBe(409);
      expect(mrp.body).toMatchObject({ reason: 'MRP_MISMATCH', field: 'lines.0.mrp' });
      const cost = await receive(t.admin, receiptBody([{ ...l, enteredPricePaise: 77_777 }]));
      expect(cost.status).toBe(201);
    });

    it('bad input is a 400 with the field and a reason, and nothing is saved', async () => {
      const med = await addMedicine(t.admin, { unitsPerPack: 10 });
      const base = line(med.id, { enteredUnit: 'PACK', enteredQuantity: 1 });
      const cases: Array<[string, Record<string, unknown>, string, string]> = [
        ['no lines', receiptBody([]), 'lines', 'NO_LINES'],
        ['unknown field', { ...receiptBody([base]), price: 1 }, 'price', 'FIELD_UNKNOWN'],
        [
          'unknown line field',
          receiptBody([{ ...base, discount: 1 }]),
          'lines.0.discount',
          'FIELD_UNKNOWN',
        ],
        [
          'text as a number',
          receiptBody([{ ...base, enteredQuantity: '4' }]),
          'lines.0.enteredQuantity',
          'NUMBER_INVALID',
        ],
        [
          'fraction',
          receiptBody([{ ...base, enteredQuantity: 1.5 }]),
          'lines.0.enteredQuantity',
          'NUMBER_INVALID',
        ],
        [
          'negative price',
          receiptBody([{ ...base, enteredPricePaise: -1 }]),
          'lines.0.enteredPricePaise',
          'MONEY_INVALID',
        ],
        [
          'zero MRP',
          receiptBody([{ ...base, mrpPerPackPaise: 0 }]),
          'lines.0.mrpPerPackPaise',
          'MONEY_INVALID',
        ],
        [
          'zero quantity',
          receiptBody([{ ...base, enteredQuantity: 0 }]),
          'lines.0.enteredQuantity',
          'QUANTITY_INVALID',
        ],
        [
          'bad expiry',
          receiptBody([{ ...base, expiry: '13/2030' }]),
          'lines.0.expiry',
          'EXPIRY_INVALID',
        ],
        [
          'bad unit',
          receiptBody([{ ...base, enteredUnit: 'CRATE' }]),
          'lines.0.enteredUnit',
          'ENTRY_UNIT_INVALID',
        ],
        [
          'box without a box level',
          receiptBody([{ ...base, enteredUnit: 'BOX' }]),
          'lines.0.enteredUnit',
          'ENTRY_UNIT_NOT_AVAILABLE',
        ],
        [
          'odd batch number',
          receiptBody([{ ...base, batchNumber: 'x;drop' }]),
          'lines.0.batchNumber',
          'BATCH_NUMBER_INVALID',
        ],
        [
          'line over the cap',
          receiptBody([{ ...base, enteredQuantity: 200_000 }]),
          'lines.0.enteredQuantity',
          'LINE_TOO_LARGE',
        ],
        [
          'future date',
          receiptBody([base], { receivedDate: '2026-12-06' }),
          'receivedDate',
          'DATE_INVALID',
        ],
        [
          'impossible date',
          receiptBody([base], { receivedDate: '2026-02-30' }),
          'receivedDate',
          'DATE_INVALID',
        ],
        [
          'blank invoice',
          receiptBody([base], { supplierInvoiceNo: '  ' }),
          'supplierInvoiceNo',
          'REQUIRED',
        ],
        [
          'unknown medicine',
          receiptBody([{ ...base, medicineId: 'nope123' }]),
          'lines.0.medicineId',
          'MEDICINE_NOT_FOUND',
        ],
        ['body not an object', [] as never, 'body', 'BODY_INVALID'],
      ];
      for (const [name, body, field, reason] of cases) {
        const res = await receive(t.admin, body as Record<string, unknown>);
        expect({
          name,
          status: res.status,
          field: res.body.field,
          reason: res.body.reason,
        }).toEqual({
          name,
          status: 400,
          field,
          reason,
        });
      }
      expect((await batchesOf(t.admin, { medicineId: med.id, filter: 'all' })).total).toBe(0);
    });

    it('the hospital day, not the server day, decides what is in the future and what has expired', async () => {
      const med = await addMedicine(t.admin);
      const l = line(med.id, { enteredUnit: 'PACK', enteredQuantity: 1 });
      // 5 Dec is today in the hospital (server clock says 4 Dec 20:00 UTC)
      expect(
        (await receive(t.admin, receiptBody([l], { receivedDate: '2026-12-05' }))).status,
      ).toBe(201);
      // a pack that expired on 4 Dec cannot be received; one expiring today (5 Dec) can
      const gone = await receive(
        t.admin,
        receiptBody([{ ...l, batchNumber: `OLD${tag()}`, expiry: '2026-12-04' }]),
      );
      expect(gone.body).toMatchObject({ reason: 'EXPIRED_STOCK_CANNOT_BE_RECEIVED' });
      const today = await receive(
        t.admin,
        receiptBody([{ ...l, batchNumber: `TOD${tag()}`, expiry: TODAY }]),
      );
      expect(today.status).toBe(201);
    });

    it('a deactivated medicine, a medicine switched off for the branch, or a supplier of another hospital cannot be received', async () => {
      const off = await addMedicine(t.admin, { unitsPerPack: 10 });
      const dead = await addMedicine(t.admin, { unitsPerPack: 10 });
      const l = (id: string) => line(id, { enteredUnit: 'PACK', enteredQuantity: 1 });
      await http().put(`/pharmacy/medicines/${dead.id}`).set(as(t.admin)).send({ active: false });
      await owner.pharmacyBranchMedicine.create({
        data: { tenantId: A.tenant, branchId: A.main, medicineId: off.id, enabled: false },
      });
      expect((await receive(t.admin, receiptBody([l(dead.id)]))).body).toMatchObject({
        reason: 'MEDICINE_INACTIVE',
      });
      expect((await receive(t.admin, receiptBody([l(off.id)]))).body).toMatchObject({
        reason: 'MEDICINE_OFF_FOR_BRANCH',
      });
      const ok = await addMedicine(t.admin, { unitsPerPack: 10 });
      const other = await receive(t.admin, receiptBody([l(ok.id)], { supplierId: supplierB }));
      expect(other.status).toBe(400);
      expect(other.body).toMatchObject({ field: 'supplierId', reason: 'SUPPLIER_NOT_FOUND' });
    });

    it('lists and opens receipts of this hospital only, newest first, searchable by invoice number', async () => {
      const med = await addMedicine(t.admin, { unitsPerPack: 10 });
      const invoice = `FIND-${tag()}`;
      const made = await receive(
        t.admin,
        receiptBody([line(med.id, { enteredUnit: 'PACK', enteredQuantity: 2 })], {
          supplierInvoiceNo: invoice,
        }),
      );
      const list = await http()
        .get('/pharmacy/stock/receipts')
        .set(as(t.admin))
        .query({ q: invoice.toLowerCase() });
      expect(list.body.total).toBe(1);
      expect(list.body.items[0]).toMatchObject({
        id: made.body.id,
        supplierName: 'Supplier A',
        lineCount: 1,
        totalPaise: 200_000,
      });
      const one = await http().get(`/pharmacy/stock/receipts/${made.body.id}`).set(as(t.admin));
      expect(one.body.lines[0]).toMatchObject({ medicineName: med.name, quantityUnits: 20 });
      const theirs = await http().get(`/pharmacy/stock/receipts/${made.body.id}`).set(as(t.adminB));
      expect(theirs.status).toBe(404);
      expect(
        (await http().get('/pharmacy/stock/receipts').set(as(t.adminB)).query({ q: invoice })).body
          .total,
      ).toBe(0);
    });
  });

  // ------------------------------------------------------------------------------------------ cost rule
  describe('cost prices are for people who may receive stock', () => {
    it('cost prices are for people who may receive stock: not for a read-only person and not for a pharmacist who may only correct', async () => {
      const med = await addMedicine(t.admin, { unitsPerPack: 10 });
      await receive(
        t.admin,
        receiptBody([line(med.id, { enteredUnit: 'PACK', enteredQuantity: 5 })]),
      );
      for (const who of [t.readOnly, t.pharmacist]) {
        const list = await batchesOf(who, { medicineId: med.id });
        expect(list.canSeeCost).toBe(false);
        expect(list.items[0]).toHaveProperty('mrpPerPackPaise', 20_000);
        expect(list.items[0]).not.toHaveProperty('costPerPackPaise');
        const detail = await http().get(`/pharmacy/stock/batches/${list.items[0].id}`).set(as(who));
        expect(JSON.stringify(detail.body)).not.toMatch(/costPerPackPaise|lineTotal|enteredPrice/);
        expect(detail.body.movements).toHaveLength(1);
      }
      const list = await batchesOf(t.admin, { medicineId: med.id });
      expect(list.canSeeCost).toBe(true);
      expect(list.items[0].costPerPackPaise).toBe(100_000);
    });
  });

  // ------------------------------------------------------------------------------------------ overview and batches
  describe('overview and batch lists', () => {
    it('one row per medicine with sellable, expired and expiring-soon units; the filters and the search work', async () => {
      const tagText = tag();
      const mk = (suffix: string, extra: Record<string, unknown> = {}) =>
        addMedicine(t.admin, {
          name: `Ovw ${tagText} ${suffix}`,
          unitsPerPack: 10,
          packsPerBox: 10,
          ...extra,
        });
      const low = await mk('low', { reorderLevel: 500 });
      const soon = await mk('soon');
      const gone = await mk('gone');
      const empty = await mk('empty');
      const put = (m: { id: string }, expiry: string, packs = 5) =>
        receive(
          t.admin,
          receiptBody([line(m.id, { enteredUnit: 'PACK', enteredQuantity: packs, expiry })]),
        );
      await put(low, '12/2030');
      await put(soon, plusDays(TODAY, 30));
      // a batch that was valid when received (backdated) and has expired since: the engine allows it, the API does not,
      // so it is made through the owner login the way the showcase data will be
      const goneBatch = await owner.pharmacyStockBatch.create({
        data: {
          tenantId: A.tenant,
          branchId: A.main,
          medicineId: gone.id,
          batchNumber: `EXP${tag()}`,
          expiryDate: new Date('2026-06-30T00:00:00Z'),
          unitsPerPack: 10,
          packsPerBox: 10,
          costPerPackPaise: 100,
          mrpPerPackPaise: 200,
        },
      });
      await http()
        .post(`/pharmacy/stock/batches/${goneBatch.id}/adjust`)
        .set(as(t.admin))
        .set('Idempotency-Key', key())
        .send({ delta: 5, reason: 'opening stock' });
      const q = { q: `Ovw ${tagText}`, pageSize: '50' };
      const all = await http().get('/pharmacy/stock/overview').set(as(t.readOnly)).query(q);
      expect(all.body.total).toBe(4);
      const byName = (n: string) =>
        all.body.items.find((i: { name: string }) => i.name.endsWith(n));
      expect(byName('low')).toMatchObject({
        sellableUnits: 50,
        belowReorder: true,
        outOfStock: false,
        sellable: { boxes: 0, packs: 5, units: 0 },
      });
      expect(byName('soon')).toMatchObject({ sellableUnits: 50, expiringUnits: 50 });
      expect(byName('gone')).toMatchObject({ sellableUnits: 0, expiredUnits: 5, outOfStock: true });
      expect(byName('empty')).toMatchObject({
        sellableUnits: 0,
        expiredUnits: 0,
        outOfStock: true,
      });
      const filtered = async (filter: string) =>
        (
          (
            await http()
              .get('/pharmacy/stock/overview')
              .set(as(t.readOnly))
              .query({ ...q, filter })
          ).body.items as Array<{ name: string }>
        )
          .map((i) => i.name.split(' ').pop())
          .sort();
      expect(await filtered('low')).toEqual(['low']);
      expect(await filtered('expiring')).toEqual(['soon']);
      expect(await filtered('expired')).toEqual(['gone']);
      expect(await filtered('out')).toEqual(['empty', 'gone']);
      expect(empty.id).toBeTruthy();
      const bad = await http()
        .get('/pharmacy/stock/overview')
        .set(as(t.readOnly))
        .query({ filter: 'weird' });
      expect(bad.status).toBe(400);
      expect(bad.body).toMatchObject({ field: 'filter', reason: 'FILTER_INVALID' });
    });

    it('a search with percent and underscore characters matches them literally', async () => {
      const res = await http()
        .get('/pharmacy/stock/overview')
        .set(as(t.readOnly))
        .query({ q: '%_%' });
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(0);
    });

    it('batch filters: available, expiring, expired, empty and all; pages and a sort by expiry', async () => {
      const med = await addMedicine(t.admin, { unitsPerPack: 10 });
      const put = (n: string, expiry: string) =>
        receive(
          t.admin,
          receiptBody([
            line(med.id, { enteredUnit: 'PACK', enteredQuantity: 1, expiry, batchNumber: n }),
          ]),
        );
      await put(`LATE${tag()}`, '12/2031');
      await put(`SOON${tag()}`, plusDays(TODAY, 10));
      const all = await batchesOf(t.admin, { medicineId: med.id, filter: 'all' });
      expect(all.items.map((b: { status: string }) => b.status)).toEqual(['EXPIRING_SOON', 'OK']);
      expect(all.items[0].daysToExpiry).toBe(10);
      expect((await batchesOf(t.admin, { medicineId: med.id, filter: 'expiring' })).total).toBe(1);
      expect((await batchesOf(t.admin, { medicineId: med.id, filter: 'expired' })).total).toBe(0);
      expect((await batchesOf(t.admin, { medicineId: med.id, filter: 'empty' })).total).toBe(0);
      const paged = await batchesOf(t.admin, {
        medicineId: med.id,
        filter: 'all',
        pageSize: '1',
        page: '2',
      });
      expect(paged).toMatchObject({ total: 2, page: 2, pageSize: 1 });
      expect(paged.items).toHaveLength(1);
      const bad = await http()
        .get('/pharmacy/stock/batches')
        .set(as(t.admin))
        .query({ filter: 'weird' });
      expect(bad.status).toBe(400);
    });

    it('another hospital sees none of this hospital stock, and cannot open or correct its batches', async () => {
      const med = await addMedicine(t.admin, { unitsPerPack: 10 });
      await receive(
        t.admin,
        receiptBody([line(med.id, { enteredUnit: 'PACK', enteredQuantity: 1 })]),
      );
      const mine = await batchesOf(t.admin, { medicineId: med.id });
      expect(mine.total).toBe(1);
      expect((await batchesOf(t.adminB, { medicineId: med.id, filter: 'all' })).total).toBe(0);
      expect(
        (await http().get(`/pharmacy/stock/batches/${mine.items[0].id}`).set(as(t.adminB))).status,
      ).toBe(404);
      const adj = await http()
        .post(`/pharmacy/stock/batches/${mine.items[0].id}/adjust`)
        .set(as(t.adminB))
        .set('Idempotency-Key', key())
        .send({ delta: -1, reason: 'attack' });
      expect(adj.status).toBe(404);
      const ov = await http()
        .get('/pharmacy/stock/overview')
        .set(as(t.adminB))
        .query({ q: med.name });
      expect(ov.body.total).toBe(0);
    });
  });

  // ------------------------------------------------------------------------------------------ adjust
  describe('adjust stock', () => {
    const stocked = async (packs = 5) => {
      const med = await addMedicine(t.admin, { unitsPerPack: 10 });
      await receive(
        t.admin,
        receiptBody([line(med.id, { enteredUnit: 'PACK', enteredQuantity: packs })]),
      );
      return {
        med,
        batch: (await batchesOf(t.admin, { medicineId: med.id })).items[0] as {
          id: string;
          quantityUnits: number;
        },
      };
    };
    const adjust = (
      token: string,
      id: string,
      body: Record<string, unknown>,
      k: string | null = key('adj'),
    ) => {
      const r = http().post(`/pharmacy/stock/batches/${id}/adjust`).set(as(token));
      if (k) r.set('Idempotency-Key', k);
      return r.send(body);
    };

    it('plus and minus with a reason; the history shows who, why and the balance; a repeat changes nothing', async () => {
      const { batch } = await stocked();
      expect(batch.quantityUnits).toBe(50);
      const k = key('adj');
      const minus = await adjust(t.admin, batch.id, { delta: -7, reason: 'broken strip' }, k);
      expect(minus.status).toBe(200);
      expect(minus.body.quantityUnits).toBe(43);
      const repeat = await adjust(t.admin, batch.id, { delta: -7, reason: 'broken strip' }, k);
      expect(repeat.body.quantityUnits).toBe(43);
      const plus = await adjust(t.admin, batch.id, { delta: 2, reason: 'count correction' });
      expect(plus.body.quantityUnits).toBe(45);
      expect(plus.body.movements[0]).toMatchObject({
        type: 'ADJUSTMENT',
        quantityDelta: 2,
        quantityAfter: 45,
        reason: 'count correction',
        createdBy: 'Person pa',
      });
      expect(plus.body.movements.map((m: { type: string }) => m.type)).toEqual([
        'ADJUSTMENT',
        'ADJUSTMENT',
        'PURCHASE',
      ]);
    });

    it('a reason is required; zero, fractions, text and unknown fields are refused; not below zero (409)', async () => {
      const { batch } = await stocked(1);
      const cases: Array<[Record<string, unknown>, number, string]> = [
        [{ delta: -1 }, 400, 'REQUIRED'],
        [{ delta: -1, reason: '   ' }, 400, 'REQUIRED'],
        [{ delta: 0, reason: 'x' }, 400, 'QUANTITY_INVALID'],
        [{ delta: 1.5, reason: 'x' }, 400, 'NUMBER_INVALID'],
        [{ delta: '3', reason: 'x' }, 400, 'NUMBER_INVALID'],
        [{ delta: 1, reason: 'x', price: 3 }, 400, 'FIELD_UNKNOWN'],
        [{ delta: -11, reason: 'too many' }, 409, 'INSUFFICIENT_STOCK'],
      ];
      for (const [body, status, reason] of cases) {
        const res = await adjust(t.admin, batch.id, body);
        expect({ body, status: res.status, reason: res.body.reason }).toEqual({
          body,
          status,
          reason,
        });
      }
      expect(
        (await http().get(`/pharmacy/stock/batches/${batch.id}`).set(as(t.admin))).body
          .quantityUnits,
      ).toBe(10);
    });

    it('a pharmacist may correct a batch (and the answer carries no cost) but cannot receive goods or read receipts', async () => {
      const { batch } = await stocked(5);
      const fixed = await adjust(t.pharmacist, batch.id, { delta: -3, reason: 'Counted again' });
      expect(fixed.status).toBe(200);
      expect(fixed.body.quantityUnits).toBe(47);
      expect(JSON.stringify(fixed.body)).not.toMatch(/costPerPackPaise|lineTotal|enteredPrice/);
      const med = await addMedicine(t.admin, { unitsPerPack: 10 });
      expect((await receive(t.pharmacist, receiptBody([line(med.id)]))).status).toBe(403);
      expect((await http().get('/pharmacy/stock/receipts').set(as(t.pharmacist))).status).toBe(403);
    });

    it('needs the adjust permission, a key, and a batch of this branch (404 otherwise)', async () => {
      const { batch } = await stocked();
      expect((await adjust(t.readOnly, batch.id, { delta: -1, reason: 'x' })).status).toBe(403);
      expect(
        (await adjust(t.admin, batch.id, { delta: -1, reason: 'x' }, null)).body,
      ).toMatchObject({ reason: 'KEY_REQUIRED' });
      expect((await adjust(t.admin, 'nosuchbatch1', { delta: -1, reason: 'x' })).status).toBe(404);
    });

    it('two corrections for the last units at once: one succeeds, one is refused, nothing goes negative', async () => {
      const { batch } = await stocked(1);
      const two = await Promise.all([
        adjust(t.admin, batch.id, { delta: -10, reason: 'one' }),
        adjust(t.admin, batch.id, { delta: -10, reason: 'two' }),
      ]);
      expect(two.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(
        (await http().get(`/pharmacy/stock/batches/${batch.id}`).set(as(t.admin))).body
          .quantityUnits,
      ).toBe(0);
    });

    it('stock of a deactivated or switched-off medicine can still be corrected', async () => {
      const { med, batch } = await stocked();
      await http().put(`/pharmacy/medicines/${med.id}`).set(as(t.admin)).send({ active: false });
      expect((await adjust(t.admin, batch.id, { delta: -1, reason: 'still ours' })).status).toBe(
        200,
      );
    });

    it('writes an audit row with the field names and no reason text', async () => {
      const { batch } = await stocked();
      await adjust(t.admin, batch.id, { delta: -1, reason: 'a secret reason' });
      const rows = await owner.auditLog.findMany({
        where: { tenantId: A.tenant, action: 'PHARMACY_STOCK_ADJUST', entityId: batch.id },
      });
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows[0]!.metadata)).not.toContain('secret');
    });
  });

  // ------------------------------------------------------------------------------------------ settings
  describe('the expiring-soon setting', () => {
    it('defaults to 90 days, is read by every stock reader and changed only with the settings permission', async () => {
      const read = await http().get('/pharmacy/stock/settings').set(as(t.readOnly));
      expect(read.body).toMatchObject({
        expiringSoonDays: 90,
        defaultDays: 90,
        minDays: 1,
        maxDays: 730,
      });
      expect(
        (
          await http()
            .put('/pharmacy/stock/settings')
            .set(as(t.pharmacist))
            .send({ expiringSoonDays: 30 })
        ).status,
      ).toBe(403);
    });

    it('a new value is saved, audited and used by the lists; bad values are refused', async () => {
      const med = await addMedicine(t.admin, { unitsPerPack: 10 });
      await receive(
        t.admin,
        receiptBody([
          line(med.id, { enteredUnit: 'PACK', enteredQuantity: 1, expiry: plusDays(TODAY, 100) }),
        ]),
      );
      const status = async () => (await batchesOf(t.admin, { medicineId: med.id })).items[0].status;
      expect(await status()).toBe('OK');
      const put = await http()
        .put('/pharmacy/stock/settings')
        .set(as(t.admin))
        .send({ expiringSoonDays: 120 });
      expect(put.body.expiringSoonDays).toBe(120);
      expect(await status()).toBe('EXPIRING_SOON');
      expect(
        await owner.auditLog.count({
          where: { tenantId: A.tenant, action: 'PHARMACY_SETTINGS_CHANGE' },
        }),
      ).toBeGreaterThanOrEqual(1);
      for (const body of [
        { expiringSoonDays: 0 },
        { expiringSoonDays: 731 },
        { expiringSoonDays: 1.5 },
        { expiringSoonDays: '30' },
        {},
        { expiringSoonDays: 30, extra: 1 },
      ]) {
        expect({
          body,
          status: (await http().put('/pharmacy/stock/settings').set(as(t.admin)).send(body)).status,
        }).toEqual({ body, status: 400 });
      }
      // another hospital is not affected
      expect(
        (await http().get('/pharmacy/stock/settings').set(as(t.adminB))).body.expiringSoonDays,
      ).toBe(90);
      await http().put('/pharmacy/stock/settings').set(as(t.admin)).send({ expiringSoonDays: 90 });
    });
  });

  // ------------------------------------------------------------------------------------------ pack lock over HTTP
  describe('pack structure lock after stock', () => {
    it('after a receipt the medicine structure cannot change (409); before it, it can', async () => {
      const med = await addMedicine(t.admin, { unitsPerPack: 10, packsPerBox: 4 });
      expect(
        (
          await http()
            .put(`/pharmacy/medicines/${med.id}`)
            .set(as(t.admin))
            .send({ unitsPerPack: 12 })
        ).status,
      ).toBe(200);
      await receive(
        t.admin,
        receiptBody([line(med.id, { enteredUnit: 'PACK', enteredQuantity: 1 })]),
      );
      const locked = await http()
        .put(`/pharmacy/medicines/${med.id}`)
        .set(as(t.admin))
        .send({ unitsPerPack: 20 });
      expect(locked.status).toBe(409);
      expect(locked.body).toMatchObject({ reason: 'PACK_STRUCTURE_LOCKED' });
    });
  });
});
