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
import { ImportsService } from './imports.service';

prepareTestEnv();
process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const HEAD = [
  'Code',
  'Name',
  'Contact person',
  'Phone',
  'Email',
  'Address',
  'GSTIN',
  'Drug licence no',
  'Active',
];

/**
 * Pharmacy P1-2: the SUPPLIERS Excel upload (HTTP, hospigo_test). The list belongs to Pharmacy alone:
 * pharmacy.masters.write opens it, opd.masters.write does not. A blank cell on an existing supplier
 * leaves that detail as it is, and bad values become exceptions that are never saved.
 */
describe('Pharmacy suppliers: Excel upload (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let imports: ImportsService;
  let A: KitHospital;
  let B: KitHospital;
  let t: {
    pharmacyAdmin: string;
    superAdmin: string;
    opdMasters: string;
    pharmacist: string;
    nobody: string;
    adminB: string;
  };
  let seq = 0;
  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const code = (p = 'IS') => `${p}${Date.now().toString(36)}${(seq += 1)}`.toUpperCase();

  async function xlsx(rows: unknown[][]): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Data');
    for (const row of rows) sheet.addRow(row.map((v) => (v === '' ? null : v)));
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  const send = (token: string, type: string, file: Buffer) =>
    http()
      .post(`/imports/${type}/upload`)
      .set(auth(token))
      .attach('file', file, { filename: 'list.xlsx', contentType: XLSX });

  async function uploaded(token: string, file: Buffer, type = 'SUPPLIERS') {
    const res = await send(token, type, file).expect(202);
    await imports.idle();
    return (await http().get(`/imports/${res.body.id}`).set(auth(token)).expect(200)).body as {
      id: string;
      status: string;
      totalRows: number;
      validRows: number;
      exceptionRows: number;
      postedRows: number;
    };
  }

  const rowsOf = async (token: string, id: string) =>
    (await http().get(`/imports/${id}/rows`).set(auth(token)).expect(200)).body.items as Array<{
      status: string;
      action: string | null;
      reason: string | null;
      field: string | null;
    }>;

  async function post(token: string, id: string) {
    await http().post(`/imports/${id}/approve`).set(auth(token)).expect(200);
    await http().post(`/imports/${id}/post`).set(auth(token)).expect(202);
    await imports.idle();
    return (await http().get(`/imports/${id}`).set(auth(token)).expect(200)).body as {
      status: string;
      postedRows: number;
    };
  }

  const row = (c: string) =>
    owner.pharmacySupplier.findUniqueOrThrow({
      where: { tenantId_code: { tenantId: A.tenant, code: c } },
    });

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    imports = app.get(ImportsService);
    app.get(AuthRedisService).setKeyPrefix(`pharm-supimp-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('PUA');
    B = await kit.hospital('PUB');
    const pharmacy = await owner.module.findUniqueOrThrow({ where: { code: 'PHARMACY' } });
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
    const pharmacist = await kit.person(A, 'pharm', [A.main], role(PHARMACIST_PERMISSIONS));
    const pharmacyAdmin = await kit.person(A, 'padm', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const opdMasters = await kit.person(
      A,
      'opdm',
      [A.main],
      role(['opd.masters.read', 'opd.masters.write', 'opd.prices.write']),
    );
    const castA = await kit.cast(A);
    const castB = await kit.cast(B);
    t = {
      superAdmin: castA.admin,
      pharmacyAdmin: pharmacyAdmin.token(A.main),
      opdMasters: opdMasters.token(A.main),
      pharmacist: pharmacist.token(A.main),
      nobody: castA.nobody,
      adminB: castB.admin,
    };
  });

  afterAll(async () => {
    await imports.idle();
    await app.close();
    await owner.$disconnect();
  });

  describe('who may upload', () => {
    it('refuses every route with no token (401)', async () => {
      expect((await http().get('/imports/templates/SUPPLIERS')).status).toBe(401);
      expect((await send('x', 'SUPPLIERS', await xlsx([HEAD, [code(), 'x']]))).status).toBe(401);
    });

    it('pharmacy.masters.write (PharmacyAdmin, Super Admin) may use the supplier list', async () => {
      for (const token of [t.pharmacyAdmin, t.superAdmin]) {
        expect((await http().get('/imports/templates/SUPPLIERS').set(auth(token))).status).toBe(
          200,
        );
        expect(
          (await send(token, 'SUPPLIERS', await xlsx([HEAD, [code(), 'Allowed']]))).status,
        ).toBe(202);
      }
      await imports.idle();
    });

    it('opd.masters.write alone does NOT open the supplier list (it still opens medicines and tests)', async () => {
      const file = await xlsx([HEAD, [code(), 'Nope']]);
      expect(
        (await http().get('/imports/templates/SUPPLIERS').set(auth(t.opdMasters))).status,
      ).toBe(403);
      expect((await send(t.opdMasters, 'SUPPLIERS', file)).status).toBe(403);
      expect(
        (await http().get('/imports/templates/MEDICINES').set(auth(t.opdMasters))).status,
      ).toBe(200);
      expect((await http().get('/imports/templates/TESTS').set(auth(t.opdMasters))).status).toBe(
        200,
      );
    });

    it('a Pharmacist (read only) and a person with no role are refused (403)', async () => {
      const file = await xlsx([HEAD, [code(), 'No']]);
      for (const token of [t.pharmacist, t.nobody]) {
        expect((await http().get('/imports/templates/SUPPLIERS').set(auth(token))).status).toBe(
          403,
        );
        expect((await send(token, 'SUPPLIERS', file)).status).toBe(403);
      }
    });

    it('the history shows each person only the lists they may use, and a supplier batch cannot be opened or posted by an OPD-only person', async () => {
      const supBatch = await uploaded(t.pharmacyAdmin, await xlsx([HEAD, [code(), 'Mine']]));
      const medBatch = await uploaded(
        t.superAdmin,
        await xlsx([
          ['Code', 'Name'],
          [code('M'), 'Med'],
        ]),
        'MEDICINES',
      );
      const pharmacyList = (await http().get('/imports').set(auth(t.pharmacyAdmin)).expect(200))
        .body.items as Array<{ id: string; type: string }>;
      expect(pharmacyList.map((b) => b.id)).toEqual(
        expect.arrayContaining([supBatch.id, medBatch.id]),
      );
      const opdList = (await http().get('/imports').set(auth(t.opdMasters)).expect(200)).body
        .items as Array<{ id: string; type: string }>;
      expect(opdList.map((b) => b.id)).not.toContain(supBatch.id);
      expect(opdList.map((b) => b.id)).toContain(medBatch.id);
      for (const res of await Promise.all([
        http().get(`/imports/${supBatch.id}`).set(auth(t.opdMasters)),
        http().get(`/imports/${supBatch.id}/rows`).set(auth(t.opdMasters)),
        http().post(`/imports/${supBatch.id}/approve`).set(auth(t.opdMasters)),
        http().post(`/imports/${supBatch.id}/post`).set(auth(t.opdMasters)),
        http().post(`/imports/${supBatch.id}/cancel`).set(auth(t.opdMasters)),
      ])) {
        expect(res.status).toBe(403);
      }
    });

    it("another hospital cannot open this hospital's batch", async () => {
      const batch = await uploaded(t.pharmacyAdmin, await xlsx([HEAD, [code(), 'Mine']]));
      expect(
        (await http().get(`/imports/${batch.id}`).set(auth(t.adminB))).status,
      ).toBeGreaterThanOrEqual(403);
      expect(
        (await http().post(`/imports/${batch.id}/post`).set(auth(t.adminB))).status,
      ).toBeGreaterThanOrEqual(403);
    });
  });

  describe('the file', () => {
    it('the template has the nine columns', async () => {
      const res = await http()
        .get('/imports/templates/SUPPLIERS')
        .set(auth(t.pharmacyAdmin))
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as Buffer);
      expect((wb.worksheets[0]!.getRow(1).values as unknown[]).slice(1)).toEqual(HEAD);
    });

    it('creates suppliers (code and name are enough), takes any GSTIN text, and saves for this hospital only', async () => {
      const full = code();
      const small = code();
      const batch = await uploaded(
        t.pharmacyAdmin,
        await xlsx([
          HEAD,
          [
            full,
            'Full Supplier',
            'R. Kumar',
            '+91 98765 43210',
            'a@b.example',
            '1 Road',
            'not-a-checked-gstin',
            'DL-1',
            'Yes',
          ],
          [small, 'Small Supplier'],
        ]),
      );
      expect(batch).toMatchObject({ validRows: 2, exceptionRows: 0 });
      expect((await post(t.pharmacyAdmin, batch.id)).postedRows).toBe(2);
      expect(await row(full)).toMatchObject({
        name: 'Full Supplier',
        contactPerson: 'R. Kumar',
        phone: '+91 98765 43210',
        email: 'a@b.example',
        address: '1 Road',
        gstin: 'not-a-checked-gstin',
        drugLicenceNo: 'DL-1',
        active: true,
      });
      expect(await row(small)).toMatchObject({ contactPerson: null, gstin: null, active: true });
      expect(
        await owner.pharmacySupplier.count({ where: { tenantId: B.tenant, code: full } }),
      ).toBe(0);
    });

    it('a blank cell on an existing supplier leaves the field as it is; a value changes it; Active blank leaves it', async () => {
      const c = code();
      await post(
        t.pharmacyAdmin,
        (
          await uploaded(
            t.pharmacyAdmin,
            await xlsx([
              HEAD,
              [c, 'Keep', 'Person', '12345', 'k@k.example', 'Addr', 'G1', 'D1', 'Yes'],
            ]),
          )
        ).id,
      );
      const blank = await uploaded(
        t.pharmacyAdmin,
        await xlsx([HEAD, [c, 'Keep', '', '', '', '', '', '', '']]),
      );
      expect((await rowsOf(t.pharmacyAdmin, blank.id)).map((r) => r.action)).toEqual(['NONE']);
      const some = await uploaded(
        t.pharmacyAdmin,
        await xlsx([HEAD, [c, 'Keep', '', '99999', '', '', '', '', 'No']]),
      );
      expect((await rowsOf(t.pharmacyAdmin, some.id)).map((r) => r.action)).toEqual(['UPDATE']);
      await post(t.pharmacyAdmin, some.id);
      expect(await row(c)).toMatchObject({
        contactPerson: 'Person',
        phone: '99999',
        email: 'k@k.example',
        gstin: 'G1',
        active: false,
      });
    });

    it('a blank Active cell never reactivates a deactivated supplier', async () => {
      const c = code('RA');
      await post(
        t.pharmacyAdmin,
        (
          await uploaded(
            t.pharmacyAdmin,
            await xlsx([HEAD, [c, 'Was active', '', '', '', '', '', '', 'Yes']]),
          )
        ).id,
      );
      await post(
        t.pharmacyAdmin,
        (
          await uploaded(
            t.pharmacyAdmin,
            await xlsx([HEAD, [c, 'Was active', '', '', '', '', '', '', 'No']]),
          )
        ).id,
      );
      expect((await row(c)).active).toBe(false);
      const again = await uploaded(
        t.pharmacyAdmin,
        await xlsx([HEAD, [c, 'Was active', '', '', '', '', '', '', '']]),
      );
      expect((await rowsOf(t.pharmacyAdmin, again.id)).map((r) => r.action)).toEqual(['NONE']);
      await http().post(`/imports/${again.id}/cancel`).set(auth(t.pharmacyAdmin)).expect(200);
      expect((await row(c)).active).toBe(false);
    });

    it('bad values become exceptions with the field and a reason, and are never saved', async () => {
      const mk = (patch: Record<number, unknown>) => {
        const base: unknown[] = [code(), 'Bad one', '', '', '', '', '', '', 'Yes'];
        for (const [i, v] of Object.entries(patch)) base[Number(i)] = v;
        return base;
      };
      const cases: Array<[string, unknown[], string, string]> = [
        ['phone letters', mk({ 3: 'call me' }), 'phone', 'PHONE_INVALID'],
        ['phone too long', mk({ 3: '1'.repeat(31) }), 'phone', 'TOO_LONG'],
        ['email', mk({ 4: 'not-an-email' }), 'email', 'EMAIL_INVALID'],
        ['address too long', mk({ 5: 'a'.repeat(301) }), 'address', 'TOO_LONG'],
        ['gstin too long', mk({ 6: 'g'.repeat(21) }), 'gstin', 'TOO_LONG'],
        ['licence too long', mk({ 7: 'd'.repeat(61) }), 'drugLicenceNo', 'TOO_LONG'],
        ['active', mk({ 8: 'maybe' }), 'active', 'ACTIVE_INVALID'],
        ['contact too long', mk({ 2: 'c'.repeat(101) }), 'contactPerson', 'TOO_LONG'],
      ];
      const good = [code(), 'Good one', '', '', '', '', '', '', 'Yes'] as unknown[];
      const noName = [code(), '', '', '', '', '', '', '', 'Yes'] as unknown[];
      const batch = await uploaded(
        t.pharmacyAdmin,
        await xlsx([HEAD, good, noName, ...cases.map((c) => c[1])]),
      );
      expect(batch).toMatchObject({
        totalRows: cases.length + 2,
        validRows: 1,
        exceptionRows: cases.length + 1,
      });
      const exceptions = (await rowsOf(t.pharmacyAdmin, batch.id)).filter(
        (r) => r.status === 'EXCEPTION',
      );
      expect({ field: exceptions[0]!.field, reason: exceptions[0]!.reason }).toEqual({
        field: 'name',
        reason: 'NAME_REQUIRED',
      });
      cases.forEach(([name, , field, reason], i) => {
        expect({
          name,
          field: exceptions[i + 1]!.field,
          reason: exceptions[i + 1]!.reason,
        }).toEqual({ name, field, reason });
      });
      await post(t.pharmacyAdmin, batch.id);
      expect(
        await owner.pharmacySupplier.count({
          where: { tenantId: A.tenant, code: good[0] as string },
        }),
      ).toBe(1);
      for (const [, r] of cases) {
        expect(
          await owner.pharmacySupplier.count({
            where: { tenantId: A.tenant, code: r[0] as string },
          }),
        ).toBe(0);
      }
    });

    it('a formula is refused, a repeated code is refused for both rows, and one bad row does not stop the good ones', async () => {
      const bad = code();
      const dup = code();
      const good = code();
      const batch = await uploaded(
        t.pharmacyAdmin,
        await xlsx([
          HEAD,
          [bad, 'Formula', '', '', '', { formula: '1+1' }],
          [dup, 'Twice one'],
          [dup, 'Twice two'],
          [good, 'Fine'],
        ]),
      );
      expect(batch).toMatchObject({ validRows: 1, exceptionRows: 3 });
      const exceptions = (await rowsOf(t.pharmacyAdmin, batch.id)).filter(
        (r) => r.status === 'EXCEPTION',
      );
      expect(exceptions.map((r) => r.reason).sort()).toEqual([
        'DUPLICATE_IN_FILE',
        'DUPLICATE_IN_FILE',
        'FORMULA_NOT_ALLOWED',
      ]);
    });

    it('the exported file uploaded again changes nothing', async () => {
      const c = code();
      await post(
        t.pharmacyAdmin,
        (
          await uploaded(
            t.pharmacyAdmin,
            await xlsx([
              HEAD,
              [c, 'Round trip', 'Person', '12345', 'r@t.example', 'Addr', 'G', 'D', 'Yes'],
            ]),
          )
        ).id,
      );
      const res = await http()
        .get('/pharmacy/suppliers/export')
        .set(auth(t.pharmacyAdmin))
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (x: Buffer) => chunks.push(x));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      const again = await uploaded(t.pharmacyAdmin, res.body as Buffer);
      expect(again.exceptionRows).toBe(0);
      expect((await rowsOf(t.pharmacyAdmin, again.id)).every((r) => r.action === 'NONE')).toBe(
        true,
      );
    });
  });
});
