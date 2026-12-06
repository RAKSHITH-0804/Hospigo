import 'reflect-metadata';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import type { INestApplication } from '@nestjs/common';
import { ModulesContainer, Reflector } from '@nestjs/core';
import request from 'supertest';
import { ensureSystemRolesForTenant } from '../../../prisma/seeds/reference';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { REQUIRE_PERMISSION_KEY } from '../access/permission.decorators';
import { AuthRedisService } from '../auth/auth-redis.service';
import { ROLE_TEMPLATES } from '../staff/staff.config';
import { PHARMACIST_PERMISSIONS, PHARMACY_ADMIN_PERMISSIONS } from './pharmacy-roles';
import { PHARMACY_MODULE_CODE, PHARMACY_PERMISSION_PREFIX } from './pharmacy-stock.config';

prepareTestEnv();
process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';

/**
 * Step P1-0, access rules of the Pharmacy module (HTTP, hospigo_test). Hospital A has Pharmacy on in
 * Main and West and off in East; hospital B never had Pharmacy. The health route needs the module
 * switch AND a permission; a Pharmacist reaches nothing of OPD billing, patients, doctors or refunds.
 */
describe('Pharmacy access rules (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let A: KitHospital;
  let B: KitHospital;
  let west: string;
  let people: {
    pharmacist: string;
    pharmacyAdmin: string;
    superAdmin: string;
    superAdminEast: string;
    superAdminWest: string;
    branchAdmin: string;
    branchAdminOtherBranch: string;
    receptionist: string;
    nobody: string;
    superAdminB: string;
  };

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const health = (token: string) => http().get('/pharmacy/health').set(auth(token));

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    app.get(AuthRedisService).setKeyPrefix(`pharm-access-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('PHA');
    B = await kit.hospital('PHB');
    const pharmacy = await owner.module.findUniqueOrThrow({
      where: { code: PHARMACY_MODULE_CODE },
    });
    west = (
      await owner.branch.create({
        data: { tenantId: A.tenant, code: 'WEST', name: 'West', accessCode: kit.uniq('pha-w-') },
      })
    ).id;
    await owner.hospitalModuleSubscription.create({
      data: { tenantId: A.tenant, moduleId: pharmacy.id },
    });
    // on in Main and West; East has the row but Indigo has switched it off
    for (const [branchId, on] of [
      [A.main, true],
      [west, true],
      [A.east, false],
    ] as const) {
      await owner.branchModule.create({
        data: { tenantId: A.tenant, branchId, moduleId: pharmacy.id, enabledByIndigo: on },
      });
    }

    const role = (permissions: readonly string[]) => ({ permissions, scope: 'BRANCH' as const });
    const pharmacist = await kit.person(A, 'pharmacist', [A.main], role(PHARMACIST_PERMISSIONS));
    const pharmacyAdmin = await kit.person(
      A,
      'pharmadmin',
      [A.main],
      role(PHARMACY_ADMIN_PERMISSIONS),
    );
    const receptionist = await kit.person(
      A,
      'recep',
      [A.main],
      role(ROLE_TEMPLATES.find((t) => t.key === 'RECEPTIONIST')!.permissions),
    );
    const castA = await kit.cast(A);
    const castB = await kit.cast(B);
    const superAdmin = await kit.person(A, 'sa2', [A.main, A.east, west], {
      roleId: A.superAdminRoleId,
      scope: 'HOSPITAL',
    });
    // a Branch Admin assigned to Main only; his token below names West, which he does not hold
    const branchAdminMainOnly = await kit.person(A, 'ba2', [A.main], {
      roleId: A.branchAdminRoleId,
      scope: 'BRANCH',
    });
    people = {
      pharmacist: pharmacist.token(A.main),
      pharmacyAdmin: pharmacyAdmin.token(A.main),
      superAdmin: superAdmin.token(A.main),
      superAdminEast: superAdmin.token(A.east),
      superAdminWest: superAdmin.token(west),
      branchAdmin: castA.branchAdmin,
      branchAdminOtherBranch: branchAdminMainOnly.token(west),
      receptionist: receptionist.token(A.main),
      nobody: castA.nobody,
      superAdminB: castB.admin,
    };
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  it('refuses a request with no token', async () => {
    expect((await http().get('/pharmacy/health')).status).toBe(401);
  });

  describe('who may call the health route (module on)', () => {
    it.each([
      ['Pharmacist', () => people.pharmacist],
      ['PharmacyAdmin', () => people.pharmacyAdmin],
      ['Super Admin', () => people.superAdmin],
      ['Branch Admin in his own branch', () => people.branchAdmin],
    ])('%s gets 200', async (_name, token) => {
      const res = await health(token());
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok' });
    });

    it('a receptionist with no pharmacy permission, and a person with no role, get a plain 403', async () => {
      for (const token of [people.receptionist, people.nobody]) {
        const res = await health(token);
        expect(res.status).toBe(403);
        expect(res.body.code).toBeUndefined();
      }
    });

    it('a Branch Admin is refused in a branch that is not his', async () => {
      const res = await health(people.branchAdminOtherBranch);
      expect([401, 403]).toContain(res.status);
    });
  });

  describe('module off', () => {
    it('Super Admin gets MODULE_OFF in a branch where Indigo switched Pharmacy off', async () => {
      const res = await health(people.superAdminEast);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('MODULE_OFF');
      // and the same person is fine where it is on
      expect((await health(people.superAdminWest)).status).toBe(200);
    });

    it('Super Admin of a hospital that never had Pharmacy gets MODULE_OFF', async () => {
      const res = await health(people.superAdminB);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('MODULE_OFF');
      expect(JSON.stringify(res.body)).not.toContain(A.tenant);
    });

    it('a hospital that restricts the module for a branch turns it off too', async () => {
      const pharmacy = await owner.module.findUniqueOrThrow({
        where: { code: PHARMACY_MODULE_CODE },
      });
      const where = { tenantId: A.tenant, branchId: west, moduleId: pharmacy.id };
      await owner.branchModule.updateMany({ where, data: { restrictedByHospital: true } });
      try {
        const res = await health(people.superAdminWest);
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('MODULE_OFF');
      } finally {
        await owner.branchModule.updateMany({ where, data: { restrictedByHospital: false } });
      }
    });
  });

  describe('Super Admin and Admin receive every Pharmacy permission', () => {
    const activeCodes = async (roleId: string): Promise<string[]> =>
      (
        await owner.rolePermission.findMany({
          where: { tenantId: A.tenant, roleId, isActive: true },
          include: { permission: true },
        })
      )
        .map((r) => r.permission.code)
        .filter((c) => c.startsWith(PHARMACY_PERMISSION_PREFIX))
        .sort();

    it('a new hospital gets all 17 on both system roles', async () => {
      const catalog = (
        await owner.permission.findMany({
          where: { code: { startsWith: PHARMACY_PERMISSION_PREFIX }, isActive: true },
        })
      )
        .map((p) => p.code)
        .sort();
      expect(catalog).toHaveLength(17);
      expect(await activeCodes(A.superAdminRoleId)).toEqual(catalog);
      expect(await activeCodes(A.branchAdminRoleId)).toEqual(catalog);
    });

    it('a hospital that existed BEFORE the codes gets them when the system roles are ensured again', async () => {
      const pharmacyPerms = await owner.permission.findMany({
        where: { code: { startsWith: PHARMACY_PERMISSION_PREFIX } },
      });
      const before = await activeCodes(A.superAdminRoleId);
      // an old hospital: its roles were made when the catalog had no Pharmacy codes
      await owner.rolePermission.deleteMany({
        where: {
          tenantId: A.tenant,
          roleId: { in: [A.superAdminRoleId, A.branchAdminRoleId] },
          permissionId: { in: pharmacyPerms.map((p) => p.id) },
        },
      });
      expect(await activeCodes(A.superAdminRoleId)).toEqual([]);
      expect((await health(people.superAdmin)).status).toBe(403);

      await ensureSystemRolesForTenant(owner, A.tenant);

      expect(await activeCodes(A.superAdminRoleId)).toEqual(before);
      expect(await activeCodes(A.branchAdminRoleId)).toEqual(before);
      expect((await health(people.superAdmin)).status).toBe(200);
    });
  });

  describe('a Pharmacist reaches nothing of OPD billing, patients, doctors or refunds', () => {
    const someId = '00000000-0000-4000-8000-000000000001';
    const routes: Array<[string, string]> = [
      ['GET', '/patients'],
      ['GET', '/patients/search?q=ab'],
      ['GET', `/patients/${someId}`],
      ['GET', `/patients/${someId}/bills`],
      ['GET', `/patients/${someId}/visits`],
      ['GET', '/doctor-profiles'],
      ['GET', '/opd/doctors'],
      ['GET', '/opd/payment-modes'],
      ['GET', `/opd/visits/${someId}`],
      ['POST', '/opd/visits'],
      ['GET', '/opd/refund-requests'],
      ['GET', '/opd/refund-requests/pending-count'],
      ['GET', '/opd/reports/daily-collection'],
    ];
    it.each(routes)(
      '%s %s is 403 for a Pharmacist and for a PharmacyAdmin',
      async (method, path) => {
        for (const token of [people.pharmacist, people.pharmacyAdmin]) {
          const call =
            method === 'POST'
              ? http().post(path).set(auth(token)).send({})
              : http().get(path).set(auth(token));
          expect((await call).status).toBe(403);
        }
      },
    );

    it('only routes under /pharmacy ask for a Pharmacy permission, and the starting sets hold nothing else', () => {
      const reflector = app.get(Reflector);
      const containers = app.get(ModulesContainer);
      const mismatched: string[] = [];
      let inside = 0;
      for (const nestModule of containers.values()) {
        for (const wrapper of nestModule.controllers.values()) {
          const { instance, metatype } = wrapper;
          if (!instance || !metatype) continue;
          const base = String(Reflect.getMetadata(PATH_METADATA, metatype) ?? '');
          const proto = Object.getPrototypeOf(instance) as object;
          for (const key of Object.getOwnPropertyNames(proto)) {
            const handler = (proto as Record<string, unknown>)[key];
            if (typeof handler !== 'function') continue;
            if (Reflect.getMetadata(METHOD_METADATA, handler) === undefined) continue;
            const meta = reflector.getAllAndOverride<{ code: string } | undefined>(
              REQUIRE_PERMISSION_KEY,
              [handler, metatype],
            );
            if (!meta) continue;
            const pharmacyCode = meta.code.startsWith(PHARMACY_PERMISSION_PREFIX);
            const pharmacyPath = base.startsWith('pharmacy');
            if (pharmacyCode && pharmacyPath) inside += 1;
            if (pharmacyCode !== pharmacyPath) {
              mismatched.push(`${base}/${key} needs ${meta.code}`);
            }
          }
        }
      }
      expect(mismatched).toEqual([]);
      expect(inside).toBeGreaterThan(0);
      for (const code of PHARMACY_ADMIN_PERMISSIONS) {
        expect(code.startsWith(PHARMACY_PERMISSION_PREFIX)).toBe(true);
      }
    });
  });
});
