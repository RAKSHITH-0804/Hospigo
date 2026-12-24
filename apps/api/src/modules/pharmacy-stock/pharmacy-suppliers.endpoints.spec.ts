import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { AuthRedisService } from '../auth/auth-redis.service';
import { ROLE_TEMPLATES } from '../staff/staff.config';
import { PHARMACIST_PERMISSIONS, PHARMACY_ADMIN_PERMISSIONS } from './pharmacy-roles';
import { PHARMACY_MODULE_CODE } from './pharmacy-stock.config';

prepareTestEnv();
process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';

/**
 * Pharmacy P1-2: the supplier master over HTTP (hospigo_test). Hospital A has Pharmacy on in Main and off
 * in East; hospital B has Pharmacy on in Main. Nothing is ever deleted; the code never changes.
 */
describe('Pharmacy supplier master (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let A: KitHospital;
  let B: KitHospital;
  let t: {
    pharmacist: string;
    pharmacyAdmin: string;
    superAdmin: string;
    superAdminEast: string;
    receptionist: string;
    nobody: string;
    adminB: string;
  };
  let seq = 0;
  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const code = (p = 'SUP') => `${p}${Date.now().toString(36)}${(seq += 1)}`.toUpperCase();
  const create = (token: string, body: Record<string, unknown>) =>
    http().post('/pharmacy/suppliers').set(auth(token)).send(body);
  const made = async (extra: Record<string, unknown> = {}, token = t.pharmacyAdmin) => {
    const res = await create(token, { code: code(), name: 'Test supplier', ...extra });
    expect(res.status).toBe(201);
    return res.body as { id: string; code: string };
  };

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    app.get(AuthRedisService).setKeyPrefix(`pharm-sup-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('PSA');
    B = await kit.hospital('PSB');
    const pharmacy = await owner.module.findUniqueOrThrow({
      where: { code: PHARMACY_MODULE_CODE },
    });
    for (const [h, branches] of [
      [
        A,
        [
          [A.main, true],
          [A.east, false],
        ] as const,
      ],
      [B, [[B.main, true]] as const],
    ] as const) {
      await owner.hospitalModuleSubscription.create({
        data: { tenantId: h.tenant, moduleId: pharmacy.id },
      });
      for (const [branchId, on] of branches) {
        await owner.branchModule.create({
          data: { tenantId: h.tenant, branchId, moduleId: pharmacy.id, enabledByIndigo: on },
        });
      }
    }
    const role = (permissions: readonly string[]) => ({ permissions, scope: 'BRANCH' as const });
    const pharmacist = await kit.person(A, 'pharm', [A.main], role(PHARMACIST_PERMISSIONS));
    const pharmacyAdmin = await kit.person(A, 'padm', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const receptionist = await kit.person(
      A,
      'rec',
      [A.main],
      role(ROLE_TEMPLATES.find((x) => x.key === 'RECEPTIONIST')!.permissions),
    );
    const superAdmin = await kit.person(A, 'sa2', [A.main, A.east], {
      roleId: A.superAdminRoleId,
      scope: 'HOSPITAL',
    });
    const castA = await kit.cast(A);
    const castB = await kit.cast(B);
    t = {
      pharmacist: pharmacist.token(A.main),
      pharmacyAdmin: pharmacyAdmin.token(A.main),
      superAdmin: superAdmin.token(A.main),
      superAdminEast: superAdmin.token(A.east),
      receptionist: receptionist.token(A.main),
      nobody: castA.nobody,
      adminB: castB.admin,
    };
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  describe('who may call', () => {
    it('refuses every route with no token (401)', async () => {
      const id = 'someid123';
      for (const res of await Promise.all([
        http().get('/pharmacy/suppliers'),
        http().get('/pharmacy/suppliers/export'),
        http().get(`/pharmacy/suppliers/${id}`),
        http().post('/pharmacy/suppliers').send({}),
        http().put(`/pharmacy/suppliers/${id}`).send({}),
      ])) {
        expect(res.status).toBe(401);
      }
    });

    it('a person with no pharmacy permission (receptionist, no role) gets a plain 403 on every route', async () => {
      const sup = await made();
      for (const token of [t.receptionist, t.nobody]) {
        for (const res of await Promise.all([
          http().get('/pharmacy/suppliers').set(auth(token)),
          http().get('/pharmacy/suppliers/export').set(auth(token)),
          http().get(`/pharmacy/suppliers/${sup.id}`).set(auth(token)),
          create(token, { code: code(), name: 'No' }),
          http().put(`/pharmacy/suppliers/${sup.id}`).set(auth(token)).send({ name: 'Hacked' }),
        ])) {
          expect(res.status).toBe(403);
          expect(res.body.code).toBeUndefined();
        }
      }
      expect(
        (await http().get(`/pharmacy/suppliers/${sup.id}`).set(auth(t.pharmacyAdmin))).body.name,
      ).toBe('Test supplier');
    });

    it('a Pharmacist (masters.read only) may read and export but not change anything', async () => {
      const sup = await made();
      expect((await http().get('/pharmacy/suppliers').set(auth(t.pharmacist))).status).toBe(200);
      expect(
        (await http().get(`/pharmacy/suppliers/${sup.id}`).set(auth(t.pharmacist))).status,
      ).toBe(200);
      expect((await http().get('/pharmacy/suppliers/export').set(auth(t.pharmacist))).status).toBe(
        200,
      );
      expect((await create(t.pharmacist, { code: code(), name: 'X' })).status).toBe(403);
      expect(
        (
          await http()
            .put(`/pharmacy/suppliers/${sup.id}`)
            .set(auth(t.pharmacist))
            .send({ name: 'Y' })
        ).status,
      ).toBe(403);
    });

    it('module off for the branch: MODULE_OFF for everyone, Super Admin included', async () => {
      const res = await http().get('/pharmacy/suppliers').set(auth(t.superAdminEast));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('MODULE_OFF');
      expect((await create(t.superAdminEast, { code: code(), name: 'X' })).status).toBe(403);
    });
  });

  describe('list and one', () => {
    it('lists the fields of a supplier', async () => {
      const sup = await made({
        name: 'Zeta Distributors',
        contactPerson: 'R. Kumar',
        phone: '+91 98765 43210',
        email: 'orders@zeta.example',
        address: '12 Market Road',
        gstin: '29ABCDE1234F1Z5',
        drugLicenceNo: 'KA-123/2020',
      });
      const res = await http()
        .get('/pharmacy/suppliers')
        .set(auth(t.pharmacyAdmin))
        .query({ q: sup.code });
      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0]).toMatchObject({
        code: sup.code,
        name: 'Zeta Distributors',
        contactPerson: 'R. Kumar',
        phone: '+91 98765 43210',
        email: 'orders@zeta.example',
        address: '12 Market Road',
        gstin: '29ABCDE1234F1Z5',
        drugLicenceNo: 'KA-123/2020',
        active: true,
      });
    });

    it('searches by name, code or contact person, filters active, and pages', async () => {
      const tag = code('SRCH');
      const a = await made({ code: `${tag}-A`, name: `Alpha ${tag}`, contactPerson: 'Mr Findme' });
      const b = await made({ code: `${tag}-B`, name: `Beta ${tag}` });
      await http()
        .put(`/pharmacy/suppliers/${b.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ active: false });
      const q = (query: Record<string, string>) =>
        http()
          .get('/pharmacy/suppliers')
          .set(auth(t.pharmacyAdmin))
          .query({ q: tag.toLowerCase(), ...query });
      const ids = (res: { body: { items: Array<{ id: string }> } }) =>
        res.body.items.map((i) => i.id);
      expect((await q({})).body.total).toBe(2);
      expect(ids(await q({ active: 'true' }))).toEqual([a.id]);
      expect(ids(await q({ active: 'false' }))).toEqual([b.id]);
      expect(ids(await q({ q: 'findme' }))).toEqual([a.id]);
      const paged = await q({ pageSize: '1' });
      expect(paged.body.items).toHaveLength(1);
      expect(paged.body.pageSize).toBe(1);
      expect((await q({ pageSize: '100000' })).body.pageSize).toBe(100);
    });

    it('refuses a bad filter (400), an unknown id (404) and a malformed id (400)', async () => {
      expect(
        (
          await http()
            .get('/pharmacy/suppliers')
            .set(auth(t.pharmacyAdmin))
            .query({ active: 'maybe' })
        ).status,
      ).toBe(400);
      expect(
        (await http().get('/pharmacy/suppliers/doesnotexist1').set(auth(t.pharmacyAdmin))).status,
      ).toBe(404);
      expect(
        (await http().get('/pharmacy/suppliers/bad id!').set(auth(t.pharmacyAdmin))).status,
      ).toBe(400);
    });
  });

  describe('create', () => {
    it('adds a supplier with the defaults and writes one audit entry of field names only', async () => {
      const c = code();
      const res = await create(t.pharmacyAdmin, { code: c, name: 'Secret Distributor Name' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        code: c,
        active: true,
        contactPerson: null,
        phone: null,
        email: null,
        address: null,
        gstin: null,
        drugLicenceNo: null,
      });
      const audit = await owner.auditLog.findMany({
        where: { tenantId: A.tenant, entityId: res.body.id, action: 'PHARMACY_SUPPLIER_CHANGE' },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]!.metadata).toEqual({ kind: 'CREATE' });
      expect(JSON.stringify(audit[0])).not.toContain('Secret Distributor');
    });

    it('trims text, turns a blank optional text into none, and takes any GSTIN text (no format check)', async () => {
      const res = await create(t.pharmacyAdmin, {
        code: code(),
        name: '  Padded Name  ',
        contactPerson: '   ',
        gstin: 'whatever-it-is',
        drugLicenceNo: null,
        active: false,
      });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        name: 'Padded Name',
        contactPerson: null,
        gstin: 'whatever-it-is',
        drugLicenceNo: null,
        active: false,
      });
    });

    it('refuses a duplicate code (409), in any letter case, and the first one is kept', async () => {
      const first = await made({ name: 'First' });
      const again = await create(t.pharmacyAdmin, { code: first.code, name: 'Second' });
      expect(again.status).toBe(409);
      expect(again.body).toMatchObject({ code: 'PHARMACY_CONFLICT', reason: 'CODE_USED' });
      expect(
        (await create(t.pharmacyAdmin, { code: first.code.toLowerCase(), name: 'Third' })).status,
      ).toBe(409);
      expect(
        (await http().get(`/pharmacy/suppliers/${first.id}`).set(auth(t.pharmacyAdmin))).body.name,
      ).toBe('First');
    });

    it('two creates of the same code at the same moment: exactly one wins', async () => {
      const c = code('RACE');
      const results = await Promise.all(
        Array.from({ length: 4 }, (_, i) =>
          create(t.pharmacyAdmin, { code: c, name: `Racer ${i}` }),
        ),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(3);
      expect(await owner.pharmacySupplier.count({ where: { tenantId: A.tenant, code: c } })).toBe(
        1,
      );
    });

    it('refuses bad input with the field and a plain reason (400)', async () => {
      const bad = async (body: Record<string, unknown>, field: string, reason: string) => {
        const res = await create(t.pharmacyAdmin, body);
        expect({
          body,
          status: res.status,
          field: res.body.field,
          reason: res.body.reason,
        }).toEqual({
          body,
          status: 400,
          field,
          reason,
        });
      };
      const ok = { code: code(), name: 'Good' };
      await bad({ name: 'No code' }, 'code', 'CODE_REQUIRED');
      await bad({ code: 'has space', name: 'x' }, 'code', 'CODE_INVALID');
      await bad({ code: 'a'.repeat(41), name: 'x' }, 'code', 'CODE_INVALID');
      await bad({ code: code() }, 'name', 'NAME_REQUIRED');
      await bad({ code: code(), name: '   ' }, 'name', 'NAME_REQUIRED');
      await bad({ ...ok, name: 'n'.repeat(151) }, 'name', 'TOO_LONG');
      await bad({ ...ok, name: 42 }, 'name', 'TEXT_INVALID');
      await bad({ ...ok, phone: 'call me' }, 'phone', 'PHONE_INVALID');
      await bad({ ...ok, phone: '1'.repeat(31) }, 'phone', 'TOO_LONG');
      await bad({ ...ok, email: 'not-an-email' }, 'email', 'EMAIL_INVALID');
      await bad({ ...ok, email: 'a b@c.d' }, 'email', 'EMAIL_INVALID');
      await bad({ ...ok, address: 'a'.repeat(301) }, 'address', 'TOO_LONG');
      await bad({ ...ok, gstin: 'g'.repeat(21) }, 'gstin', 'TOO_LONG');
      await bad({ ...ok, drugLicenceNo: 'd'.repeat(61) }, 'drugLicenceNo', 'TOO_LONG');
      await bad({ ...ok, active: 'yes' }, 'active', 'ACTIVE_INVALID');
      await bad({ ...ok, tenantId: 'other' }, 'tenantId', 'FIELD_UNKNOWN');
      await bad({ ...ok, id: 'mine' }, 'id', 'FIELD_UNKNOWN');
      expect(
        (await http().post('/pharmacy/suppliers').set(auth(t.pharmacyAdmin)).send([ok])).status,
      ).toBe(400);
      expect(
        await owner.pharmacySupplier.count({ where: { tenantId: A.tenant, code: 'has space' } }),
      ).toBe(0);
    });

    it('the hospital always comes from the token: a tenantId in the body is refused, and B never sees it', async () => {
      const c = code();
      expect(
        (await create(t.pharmacyAdmin, { code: c, name: 'Mine', tenantId: B.tenant })).status,
      ).toBe(400);
      const mine = await made({ code: c });
      const inB = await http()
        .get('/pharmacy/suppliers')
        .set(auth(t.adminB))
        .query({ q: mine.code });
      expect(inB.body.total).toBe(0);
    });
  });

  describe('update and deactivate', () => {
    it('changes only what was sent and audits the field NAMES', async () => {
      const sup = await made({ name: 'Old name', contactPerson: 'Hidden Person' });
      const res = await http()
        .put(`/pharmacy/suppliers/${sup.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ name: 'Brand New Name', phone: '98765 43210', gstin: 'GST-1' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        name: 'Brand New Name',
        phone: '98765 43210',
        gstin: 'GST-1',
        contactPerson: 'Hidden Person',
      });
      const audit = await owner.auditLog.findMany({
        where: { tenantId: A.tenant, entityId: sup.id, action: 'PHARMACY_SUPPLIER_CHANGE' },
        orderBy: { createdAt: 'asc' },
      });
      expect(audit.at(-1)!.metadata).toEqual({
        kind: 'UPDATE',
        changed: ['gstin', 'name', 'phone'],
      });
      expect(JSON.stringify(audit)).not.toMatch(/Brand New Name|Hidden Person|GST-1/);
    });

    it('sending the same values again changes nothing and writes no audit entry (replay)', async () => {
      const sup = await made({ name: 'Steady' });
      const before = await owner.auditLog.count({
        where: { tenantId: A.tenant, entityId: sup.id, source: 'EXPLICIT' },
      });
      for (let i = 0; i < 3; i += 1) {
        const res = await http()
          .put(`/pharmacy/suppliers/${sup.id}`)
          .set(auth(t.pharmacyAdmin))
          .send({ name: 'Steady', active: true });
        expect(res.status).toBe(200);
      }
      // a no-change replay writes no data-change line (the request itself is an AUTO line of the central log)
      expect(
        await owner.auditLog.count({
          where: { tenantId: A.tenant, entityId: sup.id, source: 'EXPLICIT' },
        }),
      ).toBe(before);
    });

    it('a field can be cleared with null, and the code never changes', async () => {
      const sup = await made({ phone: '12345' });
      const cleared = await http()
        .put(`/pharmacy/suppliers/${sup.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ phone: null });
      expect(cleared.body.phone).toBeNull();
      const other = await http()
        .put(`/pharmacy/suppliers/${sup.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ code: code() });
      expect(other.status).toBe(400);
      expect(other.body).toMatchObject({ field: 'code', reason: 'CODE_CANNOT_CHANGE' });
      expect(
        (
          await http()
            .put(`/pharmacy/suppliers/${sup.id}`)
            .set(auth(t.pharmacyAdmin))
            .send({ code: sup.code, name: 'Same code' })
        ).status,
      ).toBe(200);
      expect((await owner.pharmacySupplier.findUniqueOrThrow({ where: { id: sup.id } })).code).toBe(
        sup.code,
      );
    });

    it('refuses an empty change, bad values and an unknown supplier', async () => {
      const sup = await made();
      const put = (id: string, body: unknown) =>
        http()
          .put(`/pharmacy/suppliers/${id}`)
          .set(auth(t.pharmacyAdmin))
          .send(body as object);
      expect((await put(sup.id, {})).body.reason).toBe('NOTHING_TO_CHANGE');
      expect((await put(sup.id, { email: 'nope' })).body.reason).toBe('EMAIL_INVALID');
      expect((await put(sup.id, { name: '' })).body.reason).toBe('NAME_REQUIRED');
      expect((await put(sup.id, { tenantId: B.tenant })).status).toBe(400);
      expect((await put('doesnotexist1', { name: 'x' })).status).toBe(404);
    });

    it('a supplier is never deleted: there is no delete route, deactivate and reactivate keep the row', async () => {
      const sup = await made({ name: 'Keep me' });
      expect(
        (await http().delete(`/pharmacy/suppliers/${sup.id}`).set(auth(t.superAdmin))).status,
      ).toBe(404);
      const off = await http()
        .put(`/pharmacy/suppliers/${sup.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ active: false });
      expect(off.body.active).toBe(false);
      expect(
        (
          await http()
            .get('/pharmacy/suppliers')
            .set(auth(t.pharmacyAdmin))
            .query({ q: sup.code, active: 'false' })
        ).body.total,
      ).toBe(1);
      const on = await http()
        .put(`/pharmacy/suppliers/${sup.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ active: true });
      expect(on.body.active).toBe(true);
      expect(await owner.pharmacySupplier.count({ where: { id: sup.id } })).toBe(1);
    });

    it('three changes of the same supplier at the same moment all finish and leave a valid row', async () => {
      const sup = await made();
      const put = (body: object) =>
        http().put(`/pharmacy/suppliers/${sup.id}`).set(auth(t.pharmacyAdmin)).send(body);
      const results = await Promise.all([
        put({ phone: '11111' }),
        put({ gstin: 'G1' }),
        put({ active: false }),
      ]);
      expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
      expect(
        await owner.pharmacySupplier.findUniqueOrThrow({ where: { id: sup.id } }),
      ).toMatchObject({
        phone: '11111',
        gstin: 'G1',
        active: false,
      });
    });
  });

  describe('another hospital', () => {
    it('hospital A cannot read or change a supplier of hospital B (404), and B is unchanged', async () => {
      const inB = await made({ name: 'B only' }, t.adminB);
      expect(
        (await http().get(`/pharmacy/suppliers/${inB.id}`).set(auth(t.pharmacyAdmin))).status,
      ).toBe(404);
      const put = await http()
        .put(`/pharmacy/suppliers/${inB.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ name: 'Stolen', active: false });
      expect(put.status).toBe(404);
      expect(
        await owner.pharmacySupplier.findUniqueOrThrow({ where: { id: inB.id } }),
      ).toMatchObject({
        name: 'B only',
        active: true,
      });
    });

    it('the same code may exist in two hospitals', async () => {
      const c = code('SAME');
      expect((await create(t.pharmacyAdmin, { code: c, name: 'In A' })).status).toBe(201);
      expect((await create(t.adminB, { code: c, name: 'In B' })).status).toBe(201);
    });
  });

  describe('export', () => {
    const exportOf = (token: string) =>
      http()
        .get('/pharmacy/suppliers/export')
        .set(auth(token))
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });

    it('writes an Excel file with the same columns, this hospital only, text as text', async () => {
      const c = code();
      await made({
        code: c,
        name: '=SUM(A1)',
        contactPerson: 'R. Kumar',
        phone: '98765 43210',
        email: 'a@b.example',
        address: '1 Road',
        gstin: 'GST9',
        drugLicenceNo: 'DL9',
      });
      const inB = code('BONLY');
      await owner.pharmacySupplier.create({
        data: { tenantId: B.tenant, code: inB, name: 'B secret' },
      });
      const res = await exportOf(t.pharmacist);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('spreadsheetml');
      expect(res.headers['content-disposition']).toContain('suppliers.xlsx');
      expect(res.headers['cache-control']).toBe('no-store');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as Buffer);
      const sheet = wb.worksheets[0]!;
      const head = [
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
      expect((sheet.getRow(1).values as unknown[]).slice(1)).toEqual(head);
      const rows: string[][] = [];
      sheet.eachRow((r, n) => {
        if (n > 1) rows.push(head.map((_, k) => r.getCell(k + 1).text));
      });
      const at = rows.findIndex((r) => r[0] === c);
      expect(rows[at]).toEqual([
        c,
        '=SUM(A1)',
        'R. Kumar',
        '98765 43210',
        'a@b.example',
        '1 Road',
        'GST9',
        'DL9',
        'Yes',
      ]);
      expect(rows.some((r) => r[0] === inB)).toBe(false);
      expect(sheet.getCell(`B${at + 2}`).type).not.toBe(ExcelJS.ValueType.Formula);
    });

    it('writes EVERY supplier, even when the list is longer than one read of the export', async () => {
      const tag = code('BIG');
      await owner.pharmacySupplier.createMany({
        data: Array.from({ length: 2100 }, (_, i) => ({
          tenantId: B.tenant,
          code: `${tag}-${i}`,
          name: `Bulk ${tag} ${String(i).padStart(4, '0')}`,
        })),
      });
      const res = await exportOf(t.adminB);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as Buffer);
      let bulk = 0;
      wb.worksheets[0]!.eachRow((r, n) => {
        if (n > 1 && r.getCell(1).text.startsWith(`${tag}-`)) bulk += 1;
      });
      expect(bulk).toBe(2100);
    });
  });
});
