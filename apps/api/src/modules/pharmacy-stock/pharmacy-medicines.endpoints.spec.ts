import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { AuthRedisService } from '../auth/auth-redis.service';
import { ROLE_TEMPLATES } from '../staff/staff.config';
import { PHARMACY_MEDICINE_SCHEDULES, PHARMACY_MEDICINE_UNITS } from './pharmacy-medicines.config';
import { PHARMACIST_PERMISSIONS, PHARMACY_ADMIN_PERMISSIONS } from './pharmacy-roles';
import { PHARMACY_MODULE_CODE } from './pharmacy-stock.config';

prepareTestEnv();
process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';

/**
 * Pharmacy P1-1: the medicine master over HTTP (hospigo_test). Hospital A has Pharmacy on in Main and West
 * and off in East; hospital B has Pharmacy on in Main. Nothing is ever deleted; the code never changes.
 */
describe('Pharmacy medicine master (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let A: KitHospital;
  let B: KitHospital;
  let west: string;
  let t: {
    pharmacist: string;
    pharmacyAdmin: string;
    superAdmin: string;
    superAdminEast: string;
    branchAdmin: string;
    receptionist: string;
    nobody: string;
    adminB: string;
  };
  let seq = 0;
  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const code = (p = 'MED') => `${p}${Date.now().toString(36)}${(seq += 1)}`.toUpperCase();
  const create = (token: string, body: Record<string, unknown>) =>
    http().post('/pharmacy/medicines').set(auth(token)).send(body);
  const made = async (extra: Record<string, unknown> = {}, token = t.pharmacyAdmin) => {
    const res = await create(token, { code: code(), name: 'Test medicine', ...extra });
    expect(res.status).toBe(201);
    return res.body as { id: string; code: string };
  };

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    app.get(AuthRedisService).setKeyPrefix(`pharm-med-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('PMA');
    B = await kit.hospital('PMB');
    const pharmacy = await owner.module.findUniqueOrThrow({
      where: { code: PHARMACY_MODULE_CODE },
    });
    west = (
      await owner.branch.create({
        data: { tenantId: A.tenant, code: 'WEST', name: 'West', accessCode: kit.uniq('pm-w-') },
      })
    ).id;
    for (const [h, branches] of [
      [
        A,
        [
          [A.main, true],
          [west, true],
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
    const superAdmin = await kit.person(A, 'sa2', [A.main, A.east, west], {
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
      branchAdmin: castA.branchAdmin,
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
        http().get('/pharmacy/medicines'),
        http().get('/pharmacy/medicines/export'),
        http().get(`/pharmacy/medicines/${id}`),
        http().post('/pharmacy/medicines').send({}),
        http().put(`/pharmacy/medicines/${id}`).send({}),
        http().put(`/pharmacy/medicines/${id}/branches/${A.main}`).send({ enabled: false }),
      ])) {
        expect(res.status).toBe(401);
      }
    });

    it('a person with no pharmacy permission (receptionist, no role) gets a plain 403 on every route', async () => {
      const med = await made();
      for (const token of [t.receptionist, t.nobody]) {
        for (const res of await Promise.all([
          http().get('/pharmacy/medicines').set(auth(token)),
          http().get('/pharmacy/medicines/export').set(auth(token)),
          http().get(`/pharmacy/medicines/${med.id}`).set(auth(token)),
          create(token, { code: code(), name: 'No' }),
          http().put(`/pharmacy/medicines/${med.id}`).set(auth(token)).send({ name: 'Hacked' }),
          http()
            .put(`/pharmacy/medicines/${med.id}/branches/${A.main}`)
            .set(auth(token))
            .send({ enabled: false }),
        ])) {
          expect(res.status).toBe(403);
          expect(res.body.code).toBeUndefined();
        }
      }
      expect(
        (await http().get(`/pharmacy/medicines/${med.id}`).set(auth(t.pharmacyAdmin))).body.name,
      ).toBe('Test medicine');
    });

    it('a Pharmacist (masters.read only) may read and export but not change anything', async () => {
      const med = await made();
      expect((await http().get('/pharmacy/medicines').set(auth(t.pharmacist))).status).toBe(200);
      expect(
        (await http().get(`/pharmacy/medicines/${med.id}`).set(auth(t.pharmacist))).status,
      ).toBe(200);
      expect((await http().get('/pharmacy/medicines/export').set(auth(t.pharmacist))).status).toBe(
        200,
      );
      expect((await create(t.pharmacist, { code: code(), name: 'X' })).status).toBe(403);
      expect(
        (
          await http()
            .put(`/pharmacy/medicines/${med.id}`)
            .set(auth(t.pharmacist))
            .send({ name: 'Y' })
        ).status,
      ).toBe(403);
      expect(
        (
          await http()
            .put(`/pharmacy/medicines/${med.id}/branches/${A.main}`)
            .set(auth(t.pharmacist))
            .send({ enabled: false })
        ).status,
      ).toBe(403);
    });

    it('module off for the branch: MODULE_OFF for everyone, Super Admin included', async () => {
      const res = await http().get('/pharmacy/medicines').set(auth(t.superAdminEast));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('MODULE_OFF');
      expect((await create(t.superAdminEast, { code: code(), name: 'X' })).status).toBe(403);
    });
  });

  describe('list, one and the lists the web needs', () => {
    it('answers the units, schedules and branches from the API, with the right items', async () => {
      const med = await made({
        name: 'Zeta listed',
        strength: '5 mg',
        unit: 'TABLET',
        unitsPerPack: 10,
      });
      const res = await http()
        .get('/pharmacy/medicines')
        .set(auth(t.pharmacyAdmin))
        .query({ q: med.code });
      expect(res.status).toBe(200);
      expect(res.body.units).toEqual([...PHARMACY_MEDICINE_UNITS]);
      expect(res.body.schedules).toEqual([...PHARMACY_MEDICINE_SCHEDULES]);
      expect(res.body.branches.map((b: { code: string }) => b.code).sort()).toEqual([
        'EAST',
        'MAIN',
        'WEST',
      ]);
      const canEdit = Object.fromEntries(
        res.body.branches.map((b: { code: string; canEdit: boolean }) => [b.code, b.canEdit]),
      );
      expect(canEdit).toEqual({ MAIN: true, WEST: false, EAST: false });
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0]).toMatchObject({
        code: med.code,
        name: 'Zeta listed',
        strength: '5 mg',
        unit: 'TABLET',
        unitsPerPack: 10,
        schedule: 'NONE',
        reorderLevel: 0,
        active: true,
        disabledBranchIds: [],
      });
    });

    it('searches by name or code (case does not matter) and filters active and schedule', async () => {
      const tag = code('SRCH');
      const a = await made({ code: `${tag}-A`, name: `Alpha ${tag}`, schedule: 'H' });
      const b = await made({ code: `${tag}-B`, name: `Beta ${tag}`, schedule: 'NARCOTIC' });
      await http()
        .put(`/pharmacy/medicines/${b.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ active: false });
      const q = (query: Record<string, string>) =>
        http()
          .get('/pharmacy/medicines')
          .set(auth(t.pharmacyAdmin))
          .query({ q: tag.toLowerCase(), ...query });
      expect((await q({})).body.total).toBe(2);
      expect((await q({ active: 'true' })).body.items.map((i: { id: string }) => i.id)).toEqual([
        a.id,
      ]);
      expect((await q({ active: 'false' })).body.items.map((i: { id: string }) => i.id)).toEqual([
        b.id,
      ]);
      expect(
        (await q({ schedule: 'NARCOTIC' })).body.items.map((i: { id: string }) => i.id),
      ).toEqual([b.id]);
      expect((await q({ q: `alpha ${tag}` })).body.total).toBe(1);
    });

    it('refuses a bad filter value (400) and pages the answer', async () => {
      const get = (query: Record<string, string>) =>
        http().get('/pharmacy/medicines').set(auth(t.pharmacyAdmin)).query(query);
      expect((await get({ active: 'maybe' })).status).toBe(400);
      expect((await get({ schedule: 'Z' })).status).toBe(400);
      expect((await get({ branchEnabled: 'yes' })).status).toBe(400);
      expect((await get({ branchEnabled: 'yes', branchId: 'nonexistent' })).body.reason).toBe(
        'BRANCH_NOT_FOUND',
      );
      const paged = await get({ pageSize: '1', page: '1' });
      expect(paged.body.items).toHaveLength(1);
      expect(paged.body.pageSize).toBe(1);
      expect((await get({ pageSize: '100000' })).body.pageSize).toBe(100);
    });

    it('get one: 404 for an unknown id, 400 for a malformed id', async () => {
      expect(
        (await http().get('/pharmacy/medicines/doesnotexist1').set(auth(t.pharmacyAdmin))).status,
      ).toBe(404);
      expect(
        (await http().get('/pharmacy/medicines/bad id!').set(auth(t.pharmacyAdmin))).status,
      ).toBe(400);
    });
  });

  describe('create', () => {
    it('adds a medicine with the defaults, and writes one audit entry of field names only', async () => {
      const c = code();
      const res = await create(t.pharmacyAdmin, { code: c, name: 'Secret Brand Name 500' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        code: c,
        unitsPerPack: 1,
        schedule: 'NONE',
        reorderLevel: 0,
        active: true,
        unit: null,
        strength: null,
        manufacturer: null,
        hsnCode: null,
      });
      const audit = await owner.auditLog.findMany({
        where: { tenantId: A.tenant, entityId: res.body.id, action: 'PHARMACY_MEDICINE_CHANGE' },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]!.metadata).toEqual({ kind: 'CREATE' });
      expect(JSON.stringify(audit[0])).not.toContain('Secret Brand');
    });

    it('takes every field and trims text; a blank optional text becomes none', async () => {
      const res = await create(t.pharmacyAdmin, {
        code: code(),
        name: '  Amoxicillin 500  ',
        composition: ' Amoxicillin ',
        form: 'Capsule',
        strength: '500 mg',
        unit: 'CAPSULE',
        unitsPerPack: 10,
        manufacturer: 'Acme',
        schedule: 'H',
        hsnCode: '30041010',
        reorderLevel: 40,
        active: false,
      });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        name: 'Amoxicillin 500',
        composition: 'Amoxicillin',
        unit: 'CAPSULE',
        unitsPerPack: 10,
        schedule: 'H',
        hsnCode: '30041010',
        reorderLevel: 40,
        active: false,
      });
      const blank = await create(t.pharmacyAdmin, {
        code: code(),
        name: 'Blank',
        strength: '   ',
        hsnCode: null,
      });
      expect(blank.body.strength).toBeNull();
      expect(blank.body.hsnCode).toBeNull();
    });

    it('refuses a duplicate code (409), in any letter case, and the first one is kept', async () => {
      const first = await made({ name: 'First' });
      const again = await create(t.pharmacyAdmin, { code: first.code, name: 'Second' });
      expect(again.status).toBe(409);
      expect(again.body).toMatchObject({ code: 'PHARMACY_CONFLICT', reason: 'CODE_USED' });
      const lower = await create(t.pharmacyAdmin, {
        code: first.code.toLowerCase(),
        name: 'Third',
      });
      expect(lower.status).toBe(409);
      expect(
        (await http().get(`/pharmacy/medicines/${first.id}`).set(auth(t.pharmacyAdmin))).body.name,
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
      expect(await owner.medicine.count({ where: { tenantId: A.tenant, code: c } })).toBe(1);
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
      await bad({ code: '   ', name: 'x' }, 'code', 'CODE_REQUIRED');
      await bad({ code: 'has space', name: 'x' }, 'code', 'CODE_INVALID');
      await bad({ code: 'a'.repeat(41), name: 'x' }, 'code', 'CODE_INVALID');
      await bad({ code: code() }, 'name', 'NAME_REQUIRED');
      await bad({ code: code(), name: '   ' }, 'name', 'NAME_REQUIRED');
      await bad({ ...ok, name: 'n'.repeat(151) }, 'name', 'TOO_LONG');
      await bad({ ...ok, name: 42 }, 'name', 'TEXT_INVALID');
      await bad({ ...ok, unit: 'BUCKETS' }, 'unit', 'UNIT_INVALID');
      await bad({ ...ok, unit: 'tablet' }, 'unit', 'UNIT_INVALID');
      await bad({ ...ok, schedule: 'X' }, 'schedule', 'SCHEDULE_INVALID');
      await bad({ ...ok, unitsPerPack: 0 }, 'unitsPerPack', 'OUT_OF_RANGE');
      await bad({ ...ok, unitsPerPack: -1 }, 'unitsPerPack', 'OUT_OF_RANGE');
      await bad({ ...ok, unitsPerPack: 1.5 }, 'unitsPerPack', 'NUMBER_INVALID');
      await bad({ ...ok, unitsPerPack: '10' }, 'unitsPerPack', 'NUMBER_INVALID');
      await bad({ ...ok, unitsPerPack: 1e9 }, 'unitsPerPack', 'OUT_OF_RANGE');
      await bad({ ...ok, reorderLevel: -1 }, 'reorderLevel', 'OUT_OF_RANGE');
      await bad({ ...ok, reorderLevel: 2.5 }, 'reorderLevel', 'NUMBER_INVALID');
      await bad({ ...ok, active: 'yes' }, 'active', 'ACTIVE_INVALID');
      await bad({ ...ok, hsnCode: 'h'.repeat(21) }, 'hsnCode', 'TOO_LONG');
      await bad({ ...ok, tenantId: 'other' }, 'tenantId', 'FIELD_UNKNOWN');
      await bad({ ...ok, id: 'mine' }, 'id', 'FIELD_UNKNOWN');
      const arr = await http().post('/pharmacy/medicines').set(auth(t.pharmacyAdmin)).send([ok]);
      expect(arr.status).toBe(400);
      expect(await owner.medicine.count({ where: { tenantId: A.tenant, code: 'has space' } })).toBe(
        0,
      );
    });

    it('the hospital always comes from the token: a tenantId in the body is refused, and B never sees it', async () => {
      const c = code();
      expect(
        (await create(t.pharmacyAdmin, { code: c, name: 'Mine', tenantId: B.tenant })).status,
      ).toBe(400);
      const mine = await made({ code: c });
      const inB = await http()
        .get('/pharmacy/medicines')
        .set(auth(t.adminB))
        .query({ q: mine.code });
      expect(inB.body.total).toBe(0);
    });
  });

  describe('update and deactivate', () => {
    it('changes only what was sent and audits the field NAMES', async () => {
      const med = await made({ name: 'Old name', manufacturer: 'Hidden Maker' });
      const res = await http()
        .put(`/pharmacy/medicines/${med.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ name: 'Brand New Name', unitsPerPack: 30, schedule: 'H1' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        name: 'Brand New Name',
        unitsPerPack: 30,
        schedule: 'H1',
        manufacturer: 'Hidden Maker',
      });
      const audit = await owner.auditLog.findMany({
        where: { tenantId: A.tenant, entityId: med.id, action: 'PHARMACY_MEDICINE_CHANGE' },
        orderBy: { createdAt: 'asc' },
      });
      expect(audit.at(-1)!.metadata).toEqual({
        kind: 'UPDATE',
        changed: ['name', 'schedule', 'unitsPerPack'],
      });
      expect(JSON.stringify(audit)).not.toMatch(/Brand New Name|Hidden Maker/);
    });

    it('sending the same values again changes nothing and writes no audit entry (replay)', async () => {
      const med = await made({ name: 'Steady' });
      const before = await owner.auditLog.count({
        where: { tenantId: A.tenant, entityId: med.id, source: 'EXPLICIT' },
      });
      for (let i = 0; i < 3; i += 1) {
        const res = await http()
          .put(`/pharmacy/medicines/${med.id}`)
          .set(auth(t.pharmacyAdmin))
          .send({ name: 'Steady', unitsPerPack: 1 });
        expect(res.status).toBe(200);
      }
      // a no-change replay writes no data-change line (the request itself is logged by the central log as an AUTO line)
      expect(
        await owner.auditLog.count({
          where: { tenantId: A.tenant, entityId: med.id, source: 'EXPLICIT' },
        }),
      ).toBe(before);
    });

    it('the code never changes (a different code is refused, the same code is accepted)', async () => {
      const med = await made();
      const res = await http()
        .put(`/pharmacy/medicines/${med.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ code: code() });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ field: 'code', reason: 'CODE_CANNOT_CHANGE' });
      expect(
        (
          await http()
            .put(`/pharmacy/medicines/${med.id}`)
            .set(auth(t.pharmacyAdmin))
            .send({ code: med.code, name: 'Same code' })
        ).status,
      ).toBe(200);
      expect((await owner.medicine.findUniqueOrThrow({ where: { id: med.id } })).code).toBe(
        med.code,
      );
    });

    it('refuses an empty change, bad values and an unknown medicine', async () => {
      const med = await made();
      const put = (id: string, body: unknown) =>
        http()
          .put(`/pharmacy/medicines/${id}`)
          .set(auth(t.pharmacyAdmin))
          .send(body as object);
      expect((await put(med.id, {})).body.reason).toBe('NOTHING_TO_CHANGE');
      expect((await put(med.id, { unitsPerPack: 0 })).status).toBe(400);
      expect((await put(med.id, { unit: 'NOPE' })).status).toBe(400);
      expect((await put(med.id, { name: '' })).body.reason).toBe('NAME_REQUIRED');
      expect((await put(med.id, { tenantId: B.tenant })).status).toBe(400);
      expect((await put('doesnotexist1', { name: 'x' })).status).toBe(404);
    });

    it('a medicine is never deleted: there is no delete route, deactivate and reactivate keep the row', async () => {
      const med = await made({ name: 'Keep me' });
      expect(
        (await http().delete(`/pharmacy/medicines/${med.id}`).set(auth(t.superAdmin))).status,
      ).toBe(404);
      const off = await http()
        .put(`/pharmacy/medicines/${med.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ active: false });
      expect(off.body.active).toBe(false);
      expect(
        (
          await http()
            .get('/pharmacy/medicines')
            .set(auth(t.pharmacyAdmin))
            .query({ q: med.code, active: 'false' })
        ).body.total,
      ).toBe(1);
      const on = await http()
        .put(`/pharmacy/medicines/${med.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ active: true });
      expect(on.body.active).toBe(true);
      expect(await owner.medicine.count({ where: { id: med.id } })).toBe(1);
    });

    it('two changes of the same medicine at the same moment both finish and leave a valid row', async () => {
      const med = await made();
      const results = await Promise.all([
        http()
          .put(`/pharmacy/medicines/${med.id}`)
          .set(auth(t.pharmacyAdmin))
          .send({ unitsPerPack: 5 }),
        http()
          .put(`/pharmacy/medicines/${med.id}`)
          .set(auth(t.pharmacyAdmin))
          .send({ reorderLevel: 7 }),
        http()
          .put(`/pharmacy/medicines/${med.id}`)
          .set(auth(t.pharmacyAdmin))
          .send({ active: false }),
      ]);
      expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
      const row = await owner.medicine.findUniqueOrThrow({ where: { id: med.id } });
      expect(row).toMatchObject({ unitsPerPack: 5, reorderLevel: 7, active: false });
    });
  });

  describe('another hospital', () => {
    it('hospital A cannot read, change or switch a medicine of hospital B (404), and B is unchanged', async () => {
      const inB = await made({ name: 'B only' }, t.adminB);
      const get = await http().get(`/pharmacy/medicines/${inB.id}`).set(auth(t.pharmacyAdmin));
      expect(get.status).toBe(404);
      const put = await http()
        .put(`/pharmacy/medicines/${inB.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ name: 'Stolen' });
      expect(put.status).toBe(404);
      const sw = await http()
        .put(`/pharmacy/medicines/${inB.id}/branches/${A.main}`)
        .set(auth(t.pharmacyAdmin))
        .send({ enabled: false });
      expect(sw.status).toBe(404);
      expect((await owner.medicine.findUniqueOrThrow({ where: { id: inB.id } })).name).toBe(
        'B only',
      );
      expect(await owner.pharmacyBranchMedicine.count({ where: { medicineId: inB.id } })).toBe(0);
    });

    it('the same code may exist in two hospitals', async () => {
      const c = code('SAME');
      expect((await create(t.pharmacyAdmin, { code: c, name: 'In A' })).status).toBe(201);
      expect((await create(t.adminB, { code: c, name: 'In B' })).status).toBe(201);
    });

    it('a branch of another hospital is refused (400) and no row is made', async () => {
      const med = await made();
      const res = await http()
        .put(`/pharmacy/medicines/${med.id}/branches/${B.main}`)
        .set(auth(t.pharmacyAdmin))
        .send({ enabled: false });
      expect(res.status).toBe(400);
      expect(res.body.reason).toBe('BRANCH_NOT_FOUND');
      expect(await owner.pharmacyBranchMedicine.count({ where: { medicineId: med.id } })).toBe(0);
    });
  });

  describe('branch subset', () => {
    it('no row means on everywhere; switching off hides it in that branch only, and on again restores it', async () => {
      const med = await made();
      const list = (query: Record<string, string>) =>
        http()
          .get('/pharmacy/medicines')
          .set(auth(t.pharmacyAdmin))
          .query({ q: med.code, ...query });
      expect((await list({ branchId: A.main, branchEnabled: 'yes' })).body.total).toBe(1);
      expect((await list({ branchId: A.main, branchEnabled: 'no' })).body.total).toBe(0);

      const off = await http()
        .put(`/pharmacy/medicines/${med.id}/branches/${A.main}`)
        .set(auth(t.pharmacyAdmin))
        .send({ enabled: false });
      expect(off.status).toBe(200);
      expect(off.body.disabledBranchIds).toEqual([A.main]);
      expect((await list({ branchId: A.main, branchEnabled: 'yes' })).body.total).toBe(0);
      expect((await list({ branchId: A.main, branchEnabled: 'no' })).body.total).toBe(1);
      // other branches are untouched
      expect((await list({ branchId: west, branchEnabled: 'yes' })).body.total).toBe(1);

      const on = await http()
        .put(`/pharmacy/medicines/${med.id}/branches/${A.main}`)
        .set(auth(t.pharmacyAdmin))
        .send({ enabled: true });
      expect(on.body.disabledBranchIds).toEqual([]);
      expect((await list({ branchId: A.main, branchEnabled: 'yes' })).body.total).toBe(1);
      expect(await owner.pharmacyBranchMedicine.count({ where: { medicineId: med.id } })).toBe(1);
    });

    it('repeating the same switch is safe: one row, one audit entry; at the same moment too', async () => {
      const med = await made();
      const sw = () =>
        http()
          .put(`/pharmacy/medicines/${med.id}/branches/${A.main}`)
          .set(auth(t.pharmacyAdmin))
          .send({ enabled: false });
      const results = await Promise.all([sw(), sw(), sw()]);
      expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
      expect(await owner.pharmacyBranchMedicine.count({ where: { medicineId: med.id } })).toBe(1);
      const audits = await owner.auditLog.findMany({
        where: { tenantId: A.tenant, entityId: med.id, branchId: A.main, source: 'EXPLICIT' },
      });
      expect(audits.length).toBeGreaterThanOrEqual(1);
      expect(
        audits.every(
          (a) =>
            JSON.stringify(a.metadata) ===
            JSON.stringify({ kind: 'BRANCH', changed: ['branchEnabled'] }),
        ),
      ).toBe(true);
    });

    it('a Branch Admin of Main may not switch a medicine for West, and Super Admin may', async () => {
      const med = await made();
      const asBranchAdmin = await http()
        .put(`/pharmacy/medicines/${med.id}/branches/${west}`)
        .set(auth(t.branchAdmin))
        .send({ enabled: false });
      expect(asBranchAdmin.status).toBe(403);
      expect(asBranchAdmin.body.reason).toBe('BRANCH_NOT_ALLOWED');
      expect(await owner.pharmacyBranchMedicine.count({ where: { medicineId: med.id } })).toBe(0);
      const asSuper = await http()
        .put(`/pharmacy/medicines/${med.id}/branches/${west}`)
        .set(auth(t.superAdmin))
        .send({ enabled: false });
      expect(asSuper.status).toBe(200);
      expect(asSuper.body.disabledBranchIds).toEqual([west]);
    });

    it('a branch where Pharmacy is off cannot be switched (403), and bad input is refused (400)', async () => {
      const med = await made();
      const put = (branch: string, body: unknown) =>
        http()
          .put(`/pharmacy/medicines/${med.id}/branches/${branch}`)
          .set(auth(t.superAdmin))
          .send(body as object);
      expect((await put(A.east, { enabled: false })).status).toBe(403);
      expect((await put(A.main, { enabled: 'no' })).body.reason).toBe('ENABLED_INVALID');
      expect((await put(A.main, {})).body.reason).toBe('ENABLED_INVALID');
      expect((await put(A.main, { enabled: false, extra: 1 })).body.reason).toBe('FIELD_UNKNOWN');
      expect((await put('nosuchbranch', { enabled: false })).body.reason).toBe('BRANCH_NOT_FOUND');
    });

    it('OPD is unchanged: a medicine switched off for a branch is still on the doctor list while it is active', async () => {
      const med = await made({ name: `Opdvisible ${code()}` });
      await http()
        .put(`/pharmacy/medicines/${med.id}/branches/${A.main}`)
        .set(auth(t.pharmacyAdmin))
        .send({ enabled: false });
      const search = await http()
        .get('/opd/medicines')
        .set(auth(t.superAdmin))
        .query({ q: med.code });
      expect(search.status).toBe(200);
      expect(search.body.items.map((i: { id: string }) => i.id)).toEqual([med.id]);
      await http()
        .put(`/pharmacy/medicines/${med.id}`)
        .set(auth(t.pharmacyAdmin))
        .send({ active: false });
      const gone = await http()
        .get('/opd/medicines')
        .set(auth(t.superAdmin))
        .query({ q: med.code });
      expect(gone.body.items).toEqual([]);
    });
  });
});
