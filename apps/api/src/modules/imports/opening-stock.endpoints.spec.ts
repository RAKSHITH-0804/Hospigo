import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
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

const NOW = new Date('2026-12-04T20:00:00Z'); // the hospital day is 5 Dec 2026 (Asia/Kolkata)
const HEADERS = [
  'Medicine code',
  'Batch number',
  'Expiry date',
  'Quantity',
  'Unit',
  'Cost price per unit (Rs)',
  'MRP per pack (Rs)',
];
type Cell = string | number | null;

async function xlsx(rows: Cell[][], headers: string[] = HEADERS): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Pharmacy P1c(b): the opening stock import over HTTP (hospigo_test). */
describe('Pharmacy opening stock import (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let A: KitHospital;
  let B: KitHospital;
  let t: Record<
    'readOnly' | 'pharmacist' | 'admin' | 'receptionist' | 'nobody' | 'adminB' | 'adminEast',
    string
  >;
  let seq = 0;
  const http = () => request(app.getHttpServer());
  const tag = () => `${Date.now().toString(36)}${(seq += 1)}`.toUpperCase();
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  const addMedicine = async (token: string, body: Record<string, unknown> = {}) =>
    (
      await http()
        .post('/pharmacy/medicines')
        .set(as(token))
        .send({ code: `OS${tag()}`, name: `Opening medicine ${tag()}`, unitsPerPack: 10, ...body })
    ).body as { id: string; code: string };

  const upload = (token: string, file: Buffer | string, name = 'opening.xlsx') =>
    http()
      .post('/pharmacy/stock/opening-imports')
      .set(as(token))
      .attach('file', file as Buffer, name);
  const approve = (token: string, id: string) =>
    http().post(`/pharmacy/stock/opening-imports/${id}/approve`).set(as(token)).send({});
  const undo = (token: string, id: string) =>
    http().post(`/pharmacy/stock/opening-imports/${id}/undo`).set(as(token)).send({});
  const batchesOf = async (token: string, medicineId: string) =>
    (
      await http()
        .get('/pharmacy/stock/batches')
        .set(as(token))
        .query({ medicineId, filter: 'all' })
    ).body as { items: Array<{ id: string; batchNumber: string; quantityUnits: number }> };
  const row = (code: string, over: Partial<Record<number, Cell>> = {}): Cell[] => {
    const base: Cell[] = [code, `LOT${tag()}`, '2030-12-31', 4, 'PACK', 25, 40];
    for (const [i, v] of Object.entries(over)) base[Number(i)] = v as Cell;
    return base;
  };

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    app.get(AuthRedisService).setKeyPrefix(`opening-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('OSA');
    B = await kit.hospital('OSB');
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
    const readOnly = await kit.person(A, 'ro', [A.main], role(['pharmacy.stock.read']));
    const pharmacist = await kit.person(A, 'ph', [A.main], role(PHARMACIST_PERMISSIONS));
    const admin = await kit.person(A, 'pa', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const receptionist = await kit.person(A, 'rc', [A.main], role(['opd.patients.read']));
    const castA = await kit.cast(A);
    const adminEast = await kit.person(
      A,
      'pae',
      [A.main, A.east],
      role(PHARMACY_ADMIN_PERMISSIONS),
    );
    const adminB = await kit.person(B, 'pab', [B.main], role(PHARMACY_ADMIN_PERMISSIONS));
    t = {
      readOnly: readOnly.token(A.main),
      pharmacist: pharmacist.token(A.main),
      admin: admin.token(A.main),
      receptionist: receptionist.token(A.main),
      nobody: castA.nobody,
      adminB: adminB.token(B.main),
      adminEast: adminEast.token(A.east),
    };
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  describe('who may call', () => {
    it('no token is 401; nobody and a receptionist are 403 on every route', async () => {
      const urls: Array<[string, string]> = [
        ['get', '/pharmacy/stock/opening-imports/template'],
        ['post', '/pharmacy/stock/opening-imports'],
        ['get', '/pharmacy/stock/opening-imports'],
        ['get', '/pharmacy/stock/opening-imports/abc123'],
        ['get', '/pharmacy/stock/opening-imports/abc123/errors'],
        ['post', '/pharmacy/stock/opening-imports/abc123/approve'],
        ['post', '/pharmacy/stock/opening-imports/abc123/undo'],
      ];
      const call = (method: string, url: string, token?: string) => {
        const r = (http() as unknown as Record<string, (u: string) => request.Test>)[method]!(url);
        if (token) r.set(as(token));
        return r.send(method === 'get' ? undefined : {});
      };
      for (const [method, url] of urls) {
        expect({ url, s: (await call(method, url)).status }).toEqual({ url, s: 401 });
        for (const token of [t.nobody, t.receptionist, t.readOnly]) {
          expect({ url, s: (await call(method, url, token)).status }).toEqual({ url, s: 403 });
        }
      }
    });

    it('preparing needs pharmacy.stock.receive, posting and undoing need pharmacy.stock.import', async () => {
      // the Pharmacist (adjust, no receive, no import): cannot prepare, cannot post, cannot undo
      expect(
        (await http().get('/pharmacy/stock/opening-imports/template').set(as(t.pharmacist))).status,
      ).toBe(403);
      expect((await approve(t.pharmacist, 'nope123')).status).toBe(403);
      expect((await undo(t.pharmacist, 'nope123')).status).toBe(403);
      // the PharmacyAdmin holds it: an unknown id is a 404, not a 403
      expect((await approve(t.admin, 'nope123')).status).toBe(404);
      expect((await undo(t.admin, 'nope123')).status).toBe(404);
      // the PharmacyAdmin can do all
      const tpl = await http().get('/pharmacy/stock/opening-imports/template').set(as(t.admin));
      expect(tpl.status).toBe(200);
      expect(tpl.headers['content-type']).toContain('spreadsheetml');
    });
  });

  describe('preview', () => {
    it('reads the file, reports each row problem, and posts nothing', async () => {
      const ok = await addMedicine(t.admin);
      const off = await addMedicine(t.admin);
      await http()
        .put(`/pharmacy/medicines/${off.id}/branches/${A.main}`)
        .set(as(t.admin))
        .send({ enabled: false });
      const noBox = await addMedicine(t.admin); // no box level
      const dup = row(ok.code, { 1: 'DUPLOT' });
      const file = await xlsx([
        row(ok.code), // 2: fine
        row('NOSUCHCODE'), // 3
        row(ok.code, { 2: '2026-12-04' }), // 4: expired yesterday
        row(ok.code, { 3: 0 }), // 5: quantity
        row(ok.code, { 4: 'CARTON' }), // 6: unit
        row(noBox.code, { 4: 'BOX' }), // 7: no box level
        row(ok.code, { 5: '1.234' }), // 8: three decimals
        row(ok.code, { 6: 0 }), // 9: MRP zero
        row(ok.code, { 1: 'bad batch!' }), // 10
        dup, // 11 fine
        dup, // 12 duplicate
        row(off.code), // 13 off for branch
        row(ok.code, { 2: '31/12/2031' }), // 14 fine, DMY
        row(ok.code, { 2: '12/2031', 1: 'MONTHLOT' }), // 15 fine, month form
        row(ok.code, { 2: 'tomorrow' }), // 16
      ]);
      const res = await upload(t.admin, file);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        status: 'PREVIEW',
        totalRows: 15,
        errorRows: 11,
        okRows: 4,
      });
      const detail = await http()
        .get(`/pharmacy/stock/opening-imports/${res.body.id}`)
        .set(as(t.admin))
        .query({ filter: 'errors', pageSize: 100 });
      const byRow = Object.fromEntries(
        detail.body.rows.items.map((r: { rowNumber: number; errorCode: string }) => [
          r.rowNumber,
          r.errorCode,
        ]),
      );
      expect(byRow).toEqual({
        3: 'MEDICINE_NOT_FOUND',
        4: 'EXPIRED',
        5: 'QUANTITY_INVALID',
        6: 'UNIT_INVALID',
        7: 'ENTRY_UNIT_NOT_AVAILABLE',
        8: 'COST_INVALID',
        9: 'MRP_INVALID',
        10: 'BATCH_NUMBER_INVALID',
        12: 'DUPLICATE_BATCH_IN_FILE',
        13: 'MEDICINE_OFF_FOR_BRANCH',
        16: 'EXPIRY_INVALID',
      });
      expect((await batchesOf(t.admin, ok.id)).items).toHaveLength(0);
      // a file with errors can not be posted
      const posted = await approve(t.admin, res.body.id);
      expect(posted.status).toBe(409);
      expect(posted.body.reason).toBe('HAS_ERRORS');
      expect((await batchesOf(t.admin, ok.id)).items).toHaveLength(0);
    });

    it('the errors-only file holds just the problem rows, with the problem in words', async () => {
      const m = await addMedicine(t.admin);
      const res = await upload(
        t.admin,
        await xlsx([row(m.code), row('GHOST', { 1: 'LOTX' }), row(m.code, { 5: '=1+1' })]),
      );
      const file = await http()
        .get(`/pharmacy/stock/opening-imports/${res.body.id}/errors`)
        .set(as(t.admin))
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(file.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(file.body as ArrayBuffer);
      const ws = wb.worksheets[0]!;
      expect(ws.actualRowCount).toBe(3); // heading + the two problem rows
      expect(JSON.stringify(ws.getRow(2).getCell(1).value)).toContain('GHOST');
      expect(JSON.stringify(ws.getRow(2).getCell(9).value)).toContain('No medicine with this code');
      // a typed "=1+1" stays text and is not a formula
      expect(JSON.stringify(ws.getRow(3).getCell(6).value)).toContain('=1+1');
      expect(JSON.stringify(ws.getRow(3).getCell(6).value)).not.toContain('formula');
    });

    it('refuses a file that is not a real xlsx, one without the needed columns, and an empty one', async () => {
      const notXlsx = await upload(t.admin, Buffer.from('a,b,c\n1,2,3\n'), 'x.xlsx');
      expect(notXlsx.status).toBe(400);
      const noCols = await upload(t.admin, await xlsx([['a', 'b']], ['Foo', 'Bar']));
      expect(noCols.status).toBe(400);
      expect(noCols.body.reason).toBe('MISSING_COLUMNS');
      const empty = await upload(t.admin, await xlsx([]));
      expect(empty.status).toBe(400);
      expect(empty.body.reason).toBe('NO_ROWS');
    });

    it('a batch that already exists with another expiry or MRP is a row error', async () => {
      const m = await addMedicine(t.admin);
      const lot = `EXIST${tag()}`;
      const first = await upload(t.admin, await xlsx([row(m.code, { 1: lot })]));
      expect(first.body.errorRows).toBe(0);
      const a = await approve(t.admin, first.body.id);
      expect(a.status).toBe(200);
      const second = await upload(
        t.admin,
        await xlsx([row(m.code, { 1: lot, 2: '2031-01-31' }), row(m.code, { 1: lot, 6: 99 })]),
      );
      const rows = (
        await http()
          .get(`/pharmacy/stock/opening-imports/${second.body.id}`)
          .set(as(t.admin))
          .query({ filter: 'errors' })
      ).body.rows.items as Array<{ errorCode: string }>;
      expect(rows.map((r) => r.errorCode).sort()).toEqual([
        'DUPLICATE_BATCH_IN_FILE',
        'EXPIRY_MISMATCH',
      ]);
      await undo(t.admin, first.body.id);
    });
  });

  describe('approve and undo', () => {
    it('posts through the stock engine once, a second approve does nothing more, undo empties it, and it can be posted again', async () => {
      const m = await addMedicine(t.admin, { unitsPerPack: 10, packsPerBox: 5 });
      const m2 = await addMedicine(t.admin);
      const lot = `OPEN${tag()}`;
      const file = await xlsx([
        [m.code, lot, '2030-06-30', 3, 'BOX', 500, 90], // 3 boxes x 5 packs x 10 units = 150 units
        [m2.code, `P${tag()}`, '12/2029', 7, '', 12.5, 30], // 7 packs = 70 units
      ]);
      const preview = await upload(t.admin, file);
      expect(preview.body).toMatchObject({ status: 'PREVIEW', errorRows: 0, okRows: 2 });
      expect(preview.body.totalPaise).toBe(3 * 50_000 + 7 * 1250);

      const posted = await approve(t.admin, preview.body.id);
      expect(posted.status).toBe(200);
      expect(posted.body).toMatchObject({ status: 'POSTED', period: 2026 });
      expect((await batchesOf(t.admin, m.id)).items[0]).toMatchObject({
        batchNumber: lot,
        quantityUnits: 150,
      });
      expect((await batchesOf(t.admin, m2.id)).items[0]!.quantityUnits).toBe(70);

      // the movements say where they came from
      const moves = await owner.pharmacyStockMovement.findMany({
        where: { tenantId: A.tenant, referenceId: preview.body.id },
      });
      expect(moves).toHaveLength(2);
      expect(
        moves.every(
          (mv) => mv.movementType === 'PURCHASE' && mv.referenceType === 'OPENING_IMPORT',
        ),
      ).toBe(true);
      const supplier = await owner.pharmacySupplier.findFirstOrThrow({
        where: { tenantId: A.tenant, code: 'OPENING-STOCK' },
      });
      expect(supplier.name).toBe('Opening stock');

      // a second approve (double click) posts nothing more
      expect((await approve(t.admin, preview.body.id)).body.status).toBe('POSTED');
      expect((await batchesOf(t.admin, m.id)).items[0]!.quantityUnits).toBe(150);

      // another file for the same branch and year is refused
      const again = await upload(t.admin, await xlsx([row(m2.code)]));
      expect((await approve(t.admin, again.body.id)).body.reason).toBe('ALREADY_POSTED_FOR_PERIOD');
      const got = await http()
        .get(`/pharmacy/stock/opening-imports/${again.body.id}`)
        .set(as(t.admin));
      expect(got.body.postedForPeriod).toBe(true);

      // the list shows the past imports
      const list = await http().get('/pharmacy/stock/opening-imports').set(as(t.admin));
      expect(list.body.items.map((i: { id: string }) => i.id)).toEqual(
        expect.arrayContaining([preview.body.id, again.body.id]),
      );

      // undo as a whole
      const undone = await undo(t.admin, preview.body.id);
      expect(undone.status).toBe(200);
      expect(undone.body.status).toBe('UNDONE');
      expect((await batchesOf(t.admin, m.id)).items[0]!.quantityUnits).toBe(0);
      expect((await batchesOf(t.admin, m2.id)).items[0]!.quantityUnits).toBe(0);
      expect((await undo(t.admin, preview.body.id)).body.status).toBe('UNDONE'); // twice does nothing more
      expect((await approve(t.admin, preview.body.id)).body.reason).toBe('ALREADY_UNDONE');
      const reversal = await owner.pharmacyStockMovement.findMany({
        where: {
          tenantId: A.tenant,
          referenceType: 'OPENING_IMPORT_UNDO',
          referenceId: preview.body.id,
        },
      });
      expect(reversal.map((r) => r.movementType)).toEqual(['ADJUSTMENT', 'ADJUSTMENT']);
      expect(reversal.every((r) => r.quantityDelta < 0 && (r.reason ?? '').length > 0)).toBe(true);

      // the year is free again after an undo
      expect((await approve(t.admin, again.body.id)).status).toBe(200);
      expect((await undo(t.admin, again.body.id)).status).toBe(200);
    });

    it('refuses the undo as a whole when some of the stock has moved, and changes nothing', async () => {
      const m = await addMedicine(t.admin);
      const m2 = await addMedicine(t.admin);
      const preview = await upload(t.admin, await xlsx([row(m.code), row(m2.code)]));
      await approve(t.admin, preview.body.id);
      const batch = (await batchesOf(t.admin, m2.id)).items[0]!;
      const adj = await http()
        .post(`/pharmacy/stock/batches/${batch.id}/adjust`)
        .set(as(t.admin))
        .set('Idempotency-Key', `adj-${tag()}-key`)
        .send({ delta: -1, reason: 'one strip broken' });
      expect(adj.status).toBe(200);
      const res = await undo(t.admin, preview.body.id);
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('STOCK_ALREADY_MOVED');
      // nothing was reduced, not even the batch that could have been
      expect((await batchesOf(t.admin, m.id)).items[0]!.quantityUnits).toBe(40);
      expect((await batchesOf(t.admin, m2.id)).items[0]!.quantityUnits).toBe(39);
      const state = await http()
        .get(`/pharmacy/stock/opening-imports/${preview.body.id}`)
        .set(as(t.admin));
      expect(state.body.status).toBe('POSTED');
      // put the stock back so the year is free for later tests: add the strip back, then undo
      await http()
        .post(`/pharmacy/stock/batches/${batch.id}/adjust`)
        .set(as(t.admin))
        .set('Idempotency-Key', `adj-${tag()}-key`)
        .send({ delta: 1, reason: 'found again' });
      expect((await undo(t.admin, preview.body.id)).status).toBe(200);
    });

    it('two approves at the same moment post the stock once', async () => {
      const m = await addMedicine(t.admin);
      const preview = await upload(t.admin, await xlsx([row(m.code)]));
      const [a, b] = await Promise.all([
        approve(t.admin, preview.body.id),
        approve(t.admin, preview.body.id),
      ]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect((await batchesOf(t.admin, m.id)).items[0]!.quantityUnits).toBe(40);
      const receipts = await owner.pharmacyGoodsReceipt.count({
        where: { tenantId: A.tenant, supplierInvoiceNo: { startsWith: `OPEN-${preview.body.id}` } },
      });
      expect(receipts).toBe(1);
      const [u, v] = await Promise.all([
        undo(t.admin, preview.body.id),
        undo(t.admin, preview.body.id),
      ]);
      expect([u.status, v.status]).toEqual([200, 200]);
      expect((await batchesOf(t.admin, m.id)).items[0]!.quantityUnits).toBe(0);
    });

    it('a medicine switched off or made inactive after the preview stops the posting and posts nothing', async () => {
      const m = await addMedicine(t.admin);
      const m2 = await addMedicine(t.admin);
      const preview = await upload(t.admin, await xlsx([row(m.code), row(m2.code)]));
      await http()
        .put(`/pharmacy/medicines/${m2.id}/branches/${A.main}`)
        .set(as(t.admin))
        .send({ enabled: false });
      const res = await approve(t.admin, preview.body.id);
      expect(res.status).toBe(409);
      expect((await batchesOf(t.admin, m.id)).items).toHaveLength(0);
      const state = await http()
        .get(`/pharmacy/stock/opening-imports/${preview.body.id}`)
        .set(as(t.admin));
      expect(state.body.status).toBe('PREVIEW');
    });
  });

  describe('other hospitals and branches', () => {
    it('another hospital cannot read, approve or undo this import (404), and has its own year', async () => {
      const m = await addMedicine(t.admin);
      const preview = await upload(t.admin, await xlsx([row(m.code)]));
      const id = preview.body.id as string;
      expect(
        (await http().get(`/pharmacy/stock/opening-imports/${id}`).set(as(t.adminB))).status,
      ).toBe(404);
      expect(
        (await http().get(`/pharmacy/stock/opening-imports/${id}/errors`).set(as(t.adminB))).status,
      ).toBe(404);
      expect((await approve(t.adminB, id)).status).toBe(404);
      expect((await undo(t.adminB, id)).status).toBe(404);
      const listB = await http().get('/pharmacy/stock/opening-imports').set(as(t.adminB));
      expect(listB.body.items.map((i: { id: string }) => i.id)).not.toContain(id);
      // the other hospital's own medicine code does not resolve in this one
      const mb = await addMedicine(t.adminB);
      const cross = await upload(t.admin, await xlsx([row(mb.code)]));
      expect(cross.body.errorRows).toBe(1);
    });

    it('an import made in one branch cannot be seen, posted or undone from another branch of the same hospital', async () => {
      const m = await addMedicine(t.admin);
      const preview = await upload(t.admin, await xlsx([row(m.code)]));
      const id = preview.body.id as string;
      expect(
        (await http().get(`/pharmacy/stock/opening-imports/${id}`).set(as(t.adminEast))).status,
      ).toBe(404);
      expect((await approve(t.adminEast, id)).status).toBe(404);
      expect((await undo(t.adminEast, id)).status).toBe(404);
      const list = await http().get('/pharmacy/stock/opening-imports').set(as(t.adminEast));
      expect(list.body.items.map((i: { id: string }) => i.id)).not.toContain(id);
      expect((await batchesOf(t.admin, m.id)).items).toHaveLength(0);
    });
  });

  describe('hardening: two files for the same year', () => {
    it('two different files approved at the same moment: one posts, the other is a clear 409 and posts nothing', async () => {
      const m1 = await addMedicine(t.admin);
      const m2 = await addMedicine(t.admin);
      const p1 = await upload(t.admin, await xlsx([row(m1.code)]));
      const p2 = await upload(t.admin, await xlsx([row(m2.code)]));
      const res = await Promise.all([approve(t.admin, p1.body.id), approve(t.admin, p2.body.id)]);
      expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
      const loser = res.find((r) => r.status === 409)!;
      expect(loser.body.reason).toBe('ALREADY_POSTED_FOR_PERIOD');
      const q1 = (await batchesOf(t.admin, m1.id)).items[0]?.quantityUnits ?? 0;
      const q2 = (await batchesOf(t.admin, m2.id)).items[0]?.quantityUnits ?? 0;
      expect([q1, q2].sort((a, b) => a - b)).toEqual([0, 40]); // the stock of only one file exists
      const winner = res[0]!.status === 200 ? p1 : p2;
      expect((await undo(t.admin, winner.body.id)).status).toBe(200); // free the year for later tests
    });
  });

  describe('review fix: pharmacy.stock.import', () => {
    it('a Pharmacist (adjust, no import) cannot post or undo a real import; the PharmacyAdmin can', async () => {
      const m = await addMedicine(t.admin);
      const preview = await upload(t.admin, await xlsx([row(m.code)]));
      expect((await approve(t.pharmacist, preview.body.id)).status).toBe(403);
      expect((await batchesOf(t.admin, m.id)).items).toHaveLength(0); // nothing was posted
      expect((await approve(t.admin, preview.body.id)).status).toBe(200);
      expect((await undo(t.pharmacist, preview.body.id)).status).toBe(403);
      expect((await batchesOf(t.admin, m.id)).items[0]!.quantityUnits).toBe(40); // nothing was undone
      expect((await undo(t.admin, preview.body.id)).status).toBe(200);
    });
  });
});
