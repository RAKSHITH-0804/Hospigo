/**
 * docs/security/protect-super-admin-plan.md, step 1: nobody but a Super Admin changes a Super Admin
 * or an Admin. The existing staff tests never act as a wide Admin against a Super Admin; these do.
 */
import 'reflect-metadata';
import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { RequestMethod, ValidationPipe, type INestApplication } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createOwnerPrisma } from '../../database/db-test.util';
import { ensureSystemRolesForTenant } from '../../../prisma/seeds/reference';
import { MailProcessor } from '../mail/mail.processor';
import { MailService } from '../mail/mail.service';
import { AuthRedisService } from '../auth/auth-redis.service';
import { StaffController } from './staff.controller';

loadEnv({ path: path.resolve(process.cwd(), '../../.env') });
loadEnv({ path: path.resolve(process.cwd(), '.env') });

function testUrl(envKey: string, owner = false): string {
  const raw = process.env[envKey];
  if (!raw) {
    throw new Error(`${envKey} is required for the staff tests`);
  }
  const u = new URL(raw);
  if (owner) {
    if (u.pathname.replace(/^\//, '') !== 'hospigo_test') {
      throw new Error('Refusing a non-test owner database');
    }
    return u.toString();
  }
  u.pathname = '/hospigo_test';
  return u.toString();
}

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: process.env.DATABASE_URL_TEST || process.env.DATABASE_URL || '',
  DATABASE_URL_OWNER: testUrl(
    process.env.DATABASE_URL_OWNER_TEST ? 'DATABASE_URL_OWNER_TEST' : 'DATABASE_URL_OWNER',
    true,
  ),
  DATABASE_URL_HQ: testUrl('DATABASE_URL_HQ'),
  DATABASE_URL_PATIENT: testUrl('DATABASE_URL_PATIENT'),
  REDIS_URL: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  JWT_HOSPITAL_ACCESS_SECRET:
    process.env.JWT_HOSPITAL_ACCESS_SECRET || 'test-hospital-access-secret-min-32-chars!!',
  JWT_HQ_ACCESS_SECRET:
    process.env.JWT_HQ_ACCESS_SECRET || 'test-hq-access-secret-min-32-characters!!',
  JWT_PATIENT_ACCESS_SECRET:
    process.env.JWT_PATIENT_ACCESS_SECRET || 'test-patient-access-secret-min-32-chars!!',
  OTP_HASH_SECRET: process.env.OTP_HASH_SECRET || 'test-otp-hash-secret-min-32-characters!!',
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Method = 'post' | 'put';

type Hospital = {
  tenant: string;
  main: string;
  east: string;
  accessCode: string;
  roles: {
    superAdmin: string;
    admin: string;
    userManager: string;
    roleMaker: string;
    desk: string;
  };
};

type Person = { id: string; code: string; email: string; name: string; token: string };

const PASSWORD = 'Zq7!verylongpassword';

describe('protecting the Super Admin and Admin accounts (HTTP)', () => {
  jest.setTimeout(300_000);
  const owner = createOwnerPrisma();
  const mails: Array<{ kind: string; userId: string }> = [];
  let app: INestApplication;
  let tokenService: import('../auth/token.service').TokenService;
  let actionTokens: import('../auth/action-token.service').ActionTokenService;
  let passwords: import('../auth/password.service').PasswordService;
  let redis: AuthRedisService;
  let passwordHash = '';
  const stamp = Date.now();
  let seq = 0;
  /** Two branches. */
  let A: Hospital;
  /** One branch: every Admin of it is a wide one. */
  let B: Hospital;

  async function seedHospital(label: string, withEast: boolean): Promise<Hospital> {
    const branch = (code: string, isMain: boolean) => ({
      code,
      name: `${code} Branch`,
      isMain,
      accessCode: `psa-${label}-${code}-${stamp}`.toLowerCase(),
    });
    const hospital = await owner.hospital.create({
      data: {
        code: `PSA_${label}_${stamp}`,
        name: `Protect ${label}`,
        isTest: true,
        branches: {
          create: [branch('MAIN', true), ...(withEast ? [branch('EAST', false)] : [])],
        },
      },
      include: { branches: true },
    });
    const tenant = hospital.id;
    const system = await ensureSystemRolesForTenant(owner, tenant);
    const custom = async (code: string, codes: string[]): Promise<string> => {
      const role = await owner.role.create({
        data: { tenantId: tenant, code, name: `${code} ${label}` },
      });
      const perms = await owner.permission.findMany({ where: { code: { in: codes } } });
      expect(perms).toHaveLength(codes.length);
      await owner.rolePermission.createMany({
        data: perms.map((p) => ({ tenantId: tenant, roleId: role.id, permissionId: p.id })),
      });
      return role.id;
    };
    const main = hospital.branches.find((b) => b.isMain)!;
    return {
      tenant,
      main: main.id,
      east: hospital.branches.find((b) => !b.isMain)?.id ?? '',
      accessCode: main.accessCode,
      roles: {
        superAdmin: system.superAdminRoleId,
        admin: system.branchAdminRoleId,
        userManager: await custom('CUSTOM_USERS', ['user.read', 'user.write']),
        roleMaker: await custom('CUSTOM_ROLES', ['role.read', 'role.write']),
        desk: await custom('CUSTOM_DESK', ['patients.registry.read']),
      },
    };
  }

  type Make = {
    roleId: string;
    branches?: string[];
    wholeHospital?: boolean;
    /** null: has not set a password yet */
    passwordChangedAt?: Date | null;
    isActive?: boolean;
    email?: string;
  };

  async function person(h: Hospital, make: Make): Promise<Person> {
    seq += 1;
    const branches = make.branches ?? [h.main];
    const email = make.email ?? `psa${seq}.${stamp}@example.test`;
    const user = await owner.user.create({
      data: {
        tenantId: h.tenant,
        code: `P${seq}-${stamp}`,
        email,
        displayName: `Person Number${seq}`,
        phone: '9000000000',
        passwordHash,
        mustChangePassword: false,
        passwordChangedAt:
          make.passwordChangedAt === undefined ? new Date() : make.passwordChangedAt,
        isActive: make.isActive ?? true,
      },
    });
    await owner.userBranch.createMany({
      data: branches.map((branchId) => ({ tenantId: h.tenant, userId: user.id, branchId })),
    });
    const hospitalWide = make.wholeHospital ?? make.roleId === h.roles.superAdmin;
    const assignment = await owner.roleAssignment.create({
      data: {
        tenantId: h.tenant,
        userId: user.id,
        roleId: make.roleId,
        scopeType: hospitalWide ? 'HOSPITAL' : 'BRANCH',
      },
    });
    if (!hospitalWide) {
      await owner.roleAssignmentBranch.createMany({
        data: branches.map((branchId) => ({
          tenantId: h.tenant,
          assignmentId: assignment.id,
          branchId,
        })),
      });
    }
    return {
      id: user.id,
      code: user.code,
      email: user.email,
      name: user.displayName,
      token: tokenService.signHospitalAccess({
        tenantId: h.tenant,
        userId: user.id,
        branchId: branches[0]!,
      }),
    };
  }

  beforeAll(async () => {
    const { AppModule } = await import('../../app.module');
    const { TokenService } = await import('../auth/token.service');
    const { ActionTokenService } = await import('../auth/action-token.service');
    const { PasswordService } = await import('../auth/password.service');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({
        enqueue: async (job: { kind: string; userId: string }) => {
          mails.push({ kind: job.kind, userId: job.userId });
        },
        onModuleDestroy: async () => undefined,
      })
      .overrideProvider(MailProcessor)
      .useValue({ onModuleInit: () => undefined, onModuleDestroy: async () => undefined })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    tokenService = app.get(TokenService);
    actionTokens = app.get(ActionTokenService);
    passwords = app.get(PasswordService);
    redis = app.get(AuthRedisService);
    redis.setKeyPrefix(`psa-test-${stamp}:`);
    passwordHash = await passwords.hash(PASSWORD);
    A = await seedHospital('A', true);
    B = await seedHospital('B', false);
  });

  afterAll(async () => {
    await redis.clearPrefixKeys();
    await app.close();
    await owner.$disconnect();
  });

  beforeEach(async () => {
    mails.length = 0;
    await redis.clearPrefixKeys();
  });

  const http = () => request(app.getHttpServer());
  const send = (method: Method, who: Person, url: string, body?: unknown) =>
    (http() as Loose)
      [method](url)
      .set({ Authorization: `Bearer ${who.token}` })
      .send(body ?? {});
  const list = (who: Person) =>
    http()
      .get('/staff?pageSize=100')
      .set({ Authorization: `Bearer ${who.token}` });
  const login = (h: Hospital, email: string, password = PASSWORD) =>
    http().post('/auth/hospital/login').send({ accessCode: h.accessCode, email, password });

  const refused = (res: Loose, reason: string) => {
    expect({ status: res.status, code: res.body.code, reason: res.body.reason }).toEqual({
      status: 409,
      code: 'STAFF_CONFLICT',
      reason,
    });
  };

  /** Everything a refused write must leave as it was. */
  async function snapshot(h: Hospital, userId: string) {
    const [user, roles, branches] = await Promise.all([
      owner.user.findUniqueOrThrow({ where: { id: userId } }),
      owner.roleAssignment.findMany({
        where: { userId, isActive: true },
        select: { roleId: true, scopeType: true },
        orderBy: { roleId: 'asc' },
      }),
      owner.userBranch.findMany({
        where: { userId, isActive: true },
        select: { branchId: true },
        orderBy: { branchId: 'asc' },
      }),
    ]);
    const { lastLoginAt: _login, updatedAt: _updated, ...rest } = user;
    return { user: rest, roles, branches, count: await userCount(h) };
  }
  const userCount = (h: Hospital) => owner.user.count({ where: { tenantId: h.tenant } });
  const failures = (h: Hospital, actor: Person) =>
    owner.auditLog.findMany({
      where: { tenantId: h.tenant, actorUserId: actor.id, result: 'FAILURE' },
      orderBy: { createdAt: 'asc' },
    });

  const newBody = (h: Hospital, roleId: string, email?: string) => {
    seq += 1;
    return {
      name: 'New Person',
      email: email ?? `new${seq}.${stamp}@example.test`,
      branchIds: [h.main],
      roles: [{ roleId }],
    };
  };

  /** Every write /staff has on one person, as the Staff screen sends it. */
  const writes = (h: Hospital): Array<[string, Method, (id: string) => string, unknown]> => [
    ['name', 'put', (id) => `/staff/${id}`, { name: 'Taken Over' }],
    ['email', 'put', (id) => `/staff/${id}`, { email: `thief.${stamp}@example.test` }],
    ['phone', 'put', (id) => `/staff/${id}`, { phone: '9111111111' }],
    [
      'roles',
      'put',
      (id) => `/staff/${id}`,
      { branchIds: [h.main], roles: [{ roleId: h.roles.desk }] },
    ],
    ['switch off', 'post', (id) => `/staff/${id}/deactivate`, {}],
    ['switch on', 'post', (id) => `/staff/${id}/reactivate`, {}],
    ['activation link', 'post', (id) => `/staff/${id}/resend-invite`, {}],
    ['reset link', 'post', (id) => `/staff/${id}/reset-password`, {}],
  ];

  async function expectAllRefused(h: Hospital, actor: Person, target: Person, reason: string) {
    for (const [what, method, url, body] of writes(h)) {
      const before = await snapshot(h, target.id);
      const lines = (await failures(h, actor)).length;
      const res = await send(method, actor, url(target.id), body);
      expect({ what, status: res.status, reason: res.body.reason }).toEqual({
        what,
        status: 409,
        reason,
      });
      expect(await snapshot(h, target.id)).toEqual(before);
      expect(mails).toEqual([]);
      // one refusal, one line, with the staff code and nothing personal
      const after = await failures(h, actor);
      expect({ what, lines: after.length }).toEqual({ what, lines: lines + 1 });
      const line = after[after.length - 1]!;
      expect(line).toMatchObject({ entityId: target.id, entityLabel: target.code });
      expect(line.metadata).toMatchObject({ reason });
      const text = JSON.stringify(line);
      for (const personal of [target.email, target.name, 'thief', 'Taken Over', '9111111111']) {
        expect(text).not.toContain(personal);
      }
    }
  }

  describe('P: only a Super Admin changes a Super Admin or an Admin', () => {
    it('refuses the wide Admin of a one-branch hospital every write on the Super Admin', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      await person(B, { roleId: B.roles.superAdmin });
      const admin = await person(B, { roleId: B.roles.admin });
      await expectAllRefused(B, admin, sa, 'SUPER_ADMIN_PROTECTED');
    });

    it('refuses the every-branch Admin, the one-branch Admin and a custom user-manager', async () => {
      const sa = await person(A, { roleId: A.roles.superAdmin, branches: [A.main, A.east] });
      const everyBranch = await person(A, { roleId: A.roles.admin, branches: [A.main, A.east] });
      const oneBranch = await person(A, { roleId: A.roles.admin });
      const manager = await person(A, { roleId: A.roles.userManager, wholeHospital: true });
      for (const actor of [everyBranch, oneBranch, manager]) {
        await expectAllRefused(A, actor, sa, 'SUPER_ADMIN_PROTECTED');
      }
    });

    it('refuses an Admin every write on another Admin, a user-manager and a role-maker', async () => {
      const admin = await person(B, { roleId: B.roles.admin });
      for (const roleId of [B.roles.admin, B.roles.userManager, B.roles.roleMaker]) {
        const target = await person(B, { roleId });
        await expectAllRefused(B, admin, target, 'ADMIN_PROTECTED');
      }
    });

    it('also for a switched-off and a not-yet-activated Super Admin', async () => {
      const admin = await person(B, { roleId: B.roles.admin });
      const off = await person(B, { roleId: B.roles.superAdmin, isActive: false });
      const invited = await person(B, { roleId: B.roles.superAdmin, passwordChangedAt: null });
      await expectAllRefused(B, admin, off, 'SUPER_ADMIN_PROTECTED');
      await expectAllRefused(B, admin, invited, 'SUPER_ADMIN_PROTECTED');
    });

    it('stays "not found" for a protected person of another branch or hospital', async () => {
      const oneBranch = await person(A, { roleId: A.roles.admin });
      const eastAdmin = await person(A, { roleId: A.roles.admin, branches: [A.east] });
      const other = await person(B, { roleId: B.roles.superAdmin });
      for (const target of [eastAdmin, other]) {
        for (const [what, method, url, body] of writes(A)) {
          const res = await send(method, oneBranch, url(target.id), body);
          expect({ what, status: res.status }).toEqual({ what, status: 404 });
        }
      }
      // nothing about the person is written into the log of someone who may not see them
      expect((await failures(A, oneBranch)).map((l) => l.entityLabel)).toEqual(
        Array(writes(A).length * 2).fill(null),
      );
      expect(mails).toEqual([]);
    });

    it('marks the locked rows in the list: no change offered, and why', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const admin = await person(B, { roleId: B.roles.admin });
      const other = await person(B, { roleId: B.roles.userManager });
      const desk = await person(B, { roleId: B.roles.desk });
      const rows = async (who: Person) => {
        const res = await list(who);
        return (id: string) => res.body.items.find((i: Loose) => i.id === id);
      };
      const seenByAdmin = await rows(admin);
      expect(seenByAdmin(sa.id)).toMatchObject({
        level: 'SUPER_ADMIN',
        protected: true,
        editable: false,
      });
      expect(seenByAdmin(other.id)).toMatchObject({
        level: 'ADMIN',
        protected: true,
        editable: false,
      });
      expect(seenByAdmin(admin.id)).toMatchObject({ protected: false, editable: true });
      expect(seenByAdmin(desk.id)).toMatchObject({
        level: 'STAFF',
        protected: false,
        editable: true,
      });
      const seenBySuper = await rows(sa);
      for (const p of [sa, admin, other, desk]) {
        expect(seenBySuper(p.id)).toMatchObject({ protected: false, editable: true });
      }
    });

    it('lets the Super Admin do all of it to an Admin and to another Super Admin', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      for (const roleId of [B.roles.admin, B.roles.superAdmin]) {
        const target = await person(B, { roleId });
        await redis.clearPrefixKeys();
        const url = `/staff/${target.id}`;
        expect((await send('put', sa, url, { name: 'Renamed Person' })).status).toBe(200);
        expect((await send('put', sa, url, { phone: '9222222222' })).status).toBe(200);
        expect((await send('post', sa, `${url}/reset-password`)).status).toBe(200);
        expect((await send('post', sa, `${url}/deactivate`)).status).toBe(200);
        expect((await send('post', sa, `${url}/reactivate`)).status).toBe(200);
        expect(
          (await send('put', sa, url, { email: `moved${seq}.${stamp}@example.test` })).status,
        ).toBe(200);
        expect(
          (
            await send('put', sa, url, {
              branchIds: [B.main],
              roles: [{ roleId: B.roles.desk }],
            })
          ).status,
        ).toBe(200);
        const invited = await person(B, { roleId, passwordChangedAt: null });
        expect((await send('post', sa, `/staff/${invited.id}/resend-invite`)).status).toBe(200);
      }
    });

    it('lets an Admin manage ordinary staff as before', async () => {
      const admin = await person(B, { roleId: B.roles.admin });
      const desk = await person(B, { roleId: B.roles.desk });
      const url = `/staff/${desk.id}`;
      expect(
        (
          await send('put', admin, url, {
            name: 'Desk Person',
            email: `desk${seq}.${stamp}@example.test`,
            branchIds: [B.main],
            roles: [{ roleId: B.roles.desk }],
          })
        ).status,
      ).toBe(200);
      expect((await send('post', admin, `${url}/deactivate`)).status).toBe(200);
      expect((await send('post', admin, `${url}/reactivate`)).status).toBe(200);
      const invited = await person(B, { roleId: B.roles.desk, passwordChangedAt: null });
      expect((await send('post', admin, `/staff/${invited.id}/resend-invite`)).status).toBe(200);
      const other = await person(B, { roleId: B.roles.desk });
      expect((await send('post', admin, `/staff/${other.id}/reset-password`)).status).toBe(200);
      expect((await send('post', admin, '/staff', newBody(B, B.roles.desk))).status).toBe(201);
    });
  });

  describe('G: only a Super Admin makes an Admin', () => {
    it('refuses an Admin who adds or promotes to any Admin-level role, before any other check', async () => {
      const admin = await person(B, { roleId: B.roles.admin });
      const manager = await person(B, { roleId: B.roles.userManager, wholeHospital: true });
      const desk = await person(B, { roleId: B.roles.desk });
      const { admin: adminRole, superAdmin, userManager, roleMaker } = B.roles;
      for (const actor of [admin, manager]) {
        for (const roleId of [superAdmin, adminRole, userManager, roleMaker]) {
          const count = await userCount(B);
          // an address already in use: the log must still say what was really tried
          refused(
            await send('post', actor, '/staff', newBody(B, roleId, desk.email)),
            'ONLY_SUPER_ADMIN_MAKES_ADMIN',
          );
          const before = await snapshot(B, desk.id);
          refused(
            await send('put', actor, `/staff/${desk.id}`, {
              branchIds: [B.main],
              roles: [{ roleId: B.roles.desk }, { roleId }],
              confirmEmail: desk.email,
            }),
            'ONLY_SUPER_ADMIN_MAKES_ADMIN',
          );
          expect(await snapshot(B, desk.id)).toEqual(before);
          expect(await userCount(B)).toBe(count);
        }
      }
      expect(mails).toEqual([]);
    });

    it('does not offer those roles to an Admin in the form, and says why', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const admin = await person(B, { roleId: B.roles.admin });
      const options = async (who: Person) =>
        (
          await http()
            .get('/staff/options')
            .set({ Authorization: `Bearer ${who.token}` })
        ).body.roles as Loose[];
      const forAdmin = await options(admin);
      const forSuper = await options(sa);
      const { superAdmin, userManager, roleMaker, desk } = B.roles;
      for (const id of [superAdmin, B.roles.admin, userManager, roleMaker]) {
        expect(forAdmin.find((r) => r.id === id)).toMatchObject({
          assignable: false,
          reason: 'SUPER_ADMIN_ONLY',
        });
      }
      expect(forAdmin.find((r) => r.id === desk)).toMatchObject({
        level: 'STAFF',
        assignable: true,
        reason: null,
      });
      expect(forSuper.find((r) => r.id === userManager)).toMatchObject({ level: 'ADMIN' });
      for (const id of [superAdmin, B.roles.admin, desk]) {
        expect(forSuper.find((r) => r.id === id)).toMatchObject({ reason: null });
      }
    });
  });

  describe('O: your own email is changed in My profile only', () => {
    it('refuses a new address for yourself, and accepts your own name and phone', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const admin = await person(B, { roleId: B.roles.admin });
      for (const me of [sa, admin]) {
        const url = `/staff/${me.id}`;
        refused(
          await send('put', me, url, {
            name: 'My Name',
            email: `other${seq}.${stamp}@example.test`,
          }),
          'OWN_EMAIL_IN_PROFILE',
        );
        expect((await snapshot(B, me.id)).user).toMatchObject({
          email: me.email,
          displayName: me.name,
        });
        // the form sends the address on every save, in whatever case: that is not a change
        const res = await send('put', me, url, {
          name: 'My Name',
          phone: '9333333333',
          email: me.email.toUpperCase(),
        });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ name: 'My Name', phone: '9333333333', email: me.email });
      }
    });

    it('an unchanged address is not recorded as a change, so a reset link is not blocked', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const desk = await person(B, { roleId: B.roles.desk });
      expect(
        (await send('put', sa, `/staff/${desk.id}`, { phone: '9444444444', email: desk.email }))
          .status,
      ).toBe(200);
      const line = await owner.auditLog.findFirstOrThrow({
        where: { tenantId: B.tenant, action: 'STAFF_CHANGE', entityId: desk.id },
      });
      expect(line.metadata).toEqual({ changed: ['phone'], self: false });
      expect((await send('post', sa, `/staff/${desk.id}/reset-password`)).status).toBe(200);
    });
  });

  describe('L: one Super Admin who can sign in always remains', () => {
    it('two Super Admins switching each other off at once leave one', async () => {
      for (let round = 0; round < 3; round += 1) {
        const h = await seedHospital(`RACE${round}`, false);
        const one = await person(h, { roleId: h.roles.superAdmin });
        const two = await person(h, { roleId: h.roles.superAdmin });
        const results = await Promise.all([
          send('post', one, `/staff/${two.id}/deactivate`),
          send('post', two, `/staff/${one.id}/deactivate`),
        ]);
        // the loser is refused by the lock (409) or, if it started late, by the permission check (403)
        const [first, second] = results.map((r: Loose) => r.status as number).sort();
        expect(first).toBe(200);
        expect([403, 409]).toContain(second);
        expect(
          await owner.user.count({ where: { tenantId: h.tenant, isActive: true } }),
        ).toBeGreaterThanOrEqual(1);
      }
    });

    it('two Super Admins taking the role from each other at once leave one', async () => {
      const h = await seedHospital('DEMOTE', false);
      const one = await person(h, { roleId: h.roles.superAdmin });
      const two = await person(h, { roleId: h.roles.superAdmin });
      const body = { branchIds: [h.main], roles: [{ roleId: h.roles.desk }] };
      const results = await Promise.all([
        send('put', one, `/staff/${two.id}`, body),
        send('put', two, `/staff/${one.id}`, body),
      ]);
      expect(results.map((r: Loose) => r.status).sort()).toEqual([200, 409]);
      expect(
        await owner.roleAssignment.count({
          where: { tenantId: h.tenant, roleId: h.roles.superAdmin, isActive: true },
        }),
      ).toBe(1);
    });

    it('does not count a Super Admin who never set a password, or works in no branch', async () => {
      const h = await seedHospital('LONE', false);
      const temporary = await person(h, {
        roleId: h.roles.superAdmin,
        passwordChangedAt: null,
      });
      const nowhere = await person(h, { roleId: h.roles.superAdmin });
      await owner.userBranch.updateMany({
        where: { userId: nowhere.id },
        data: { isActive: false },
      });
      const real = await person(h, { roleId: h.roles.superAdmin });
      const body = { branchIds: [h.main], roles: [{ roleId: h.roles.desk }] };
      refused(await send('post', temporary, `/staff/${real.id}/deactivate`), 'LAST_SUPER_ADMIN');
      refused(await send('put', temporary, `/staff/${real.id}`, body), 'LAST_SUPER_ADMIN');
      // the others may be switched off: the real one stays
      expect((await send('post', real, `/staff/${temporary.id}/deactivate`)).status).toBe(200);
    });
  });

  describe('promotion ends what was prepared before it', () => {
    /** A person with a session, an unused reset link and a password they know. */
    async function prepared(h: Hospital) {
      const desk = await person(h, { roleId: h.roles.desk });
      const signedIn = await login(h, desk.email);
      expect(signedIn.status).toBe(200);
      const { rawToken } = await actionTokens.createHospitalToken({
        tenantId: h.tenant,
        userId: desk.id,
        purpose: 'PASSWORD_RESET',
        requestId: 'psa-test',
      });
      return { desk, refreshToken: signedIn.body.refreshToken as string, link: rawToken };
    }
    const promote = (h: Hospital, roleId: string, extra: Record<string, unknown>) => ({
      branchIds: [h.main],
      roles: [{ roleId }],
      ...extra,
    });

    it('needs the address confirmed; nothing changes without it', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const desk = await person(B, { roleId: B.roles.desk });
      const before = await snapshot(B, desk.id);
      for (const confirmEmail of [undefined, '', 'someone.else@example.test', 42]) {
        refused(
          await send('put', sa, `/staff/${desk.id}`, promote(B, B.roles.admin, { confirmEmail })),
          'CONFIRM_ADDRESS',
        );
      }
      // the confirmed address must be the one the link goes to: the new one when it changes too
      refused(
        await send(
          'put',
          sa,
          `/staff/${desk.id}`,
          promote(B, B.roles.admin, {
            email: `fresh.${stamp}@example.test`,
            confirmEmail: desk.email,
          }),
        ),
        'CONFIRM_ADDRESS',
      );
      expect(await snapshot(B, desk.id)).toEqual(before);
      expect(mails).toEqual([]);
    });

    it.each(['admin', 'superAdmin', 'userManager', 'roleMaker'] as const)(
      'to %s without the tick: password and link stay; the person is signed out',
      async (role) => {
        const sa = await person(B, { roleId: B.roles.superAdmin });
        const { desk, refreshToken, link } = await prepared(B);
        mails.length = 0;
        const res = await send(
          'put',
          sa,
          `/staff/${desk.id}`,
          promote(B, B.roles[role], { confirmEmail: desk.email }),
        );
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ status: 'ACTIVE' });
        expect(res.body.activationSent).toBeUndefined();
        expect(mails).toEqual([]);
        expect((await http().post('/auth/refresh').send({ refreshToken })).status).toBe(401);
        const old = await send('put', desk, `/staff/${desk.id}`, { phone: '9666666666' });
        expect(old.status).toBe(401);
        expect((await login(B, desk.email)).status).toBe(200);
        expect(
          (await http().post('/auth/reset-password').send({ token: link, newPassword: PASSWORD }))
            .status,
        ).toBe(204);
        const line = await owner.auditLog.findFirstOrThrow({
          where: { tenantId: B.tenant, action: 'STAFF_CHANGE', entityId: desk.id },
        });
        expect(line.metadata).toMatchObject({ promoted: true, newPassword: false });
        const feed = await http()
          .get(`/activity?user=${sa.id}`)
          .set({ Authorization: `Bearer ${sa.token}` });
        expect(feed.body.items.find((i: Loose) => i.action === 'STAFF_CHANGE')?.note).toBe(
          'PROMOTED_PASSWORD_KEPT',
        );
      },
    );

    it('without the tick, a link sent to a previous address is cancelled with the change', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const { desk, link } = await prepared(B);
      const email = `moved.kept.${stamp}@example.test`;
      const res = await send(
        'put',
        sa,
        `/staff/${desk.id}`,
        promote(B, B.roles.admin, { email, confirmEmail: email }),
      );
      expect(res.status).toBe(200);
      expect(
        (await http().post('/auth/reset-password').send({ token: link, newPassword: PASSWORD }))
          .status,
      ).toBe(400);
      expect((await login(B, email)).status).toBe(200);
    });

    it('a changed address cancels the links sent to the old one, also before a later promotion', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const { desk, link } = await prepared(B);
      const email = `corrected.${stamp}@example.test`;
      expect((await send('put', sa, `/staff/${desk.id}`, { email })).status).toBe(200);
      expect(
        (
          await send(
            'put',
            sa,
            `/staff/${desk.id}`,
            promote(B, B.roles.admin, { confirmEmail: email }),
          )
        ).status,
      ).toBe(200);
      expect(
        (await http().post('/auth/reset-password').send({ token: link, newPassword: PASSWORD }))
          .status,
      ).toBe(400);
    });

    it('refuses a tick that is not yes or no, and changes nothing', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const desk = await person(B, { roleId: B.roles.desk });
      const before = await snapshot(B, desk.id);
      for (const askNewPassword of ['true', 1, null]) {
        const res = await send(
          'put',
          sa,
          `/staff/${desk.id}`,
          promote(B, B.roles.admin, { confirmEmail: desk.email, askNewPassword }),
        );
        expect(res.status).toBe(400);
        expect(res.body.field).toBe('askNewPassword');
      }
      expect(await snapshot(B, desk.id)).toEqual(before);
    });

    it.each(['admin', 'superAdmin', 'userManager', 'roleMaker'] as const)(
      'to %s with the tick: old password, session and link stop; an activation link is sent',
      async (role) => {
        const sa = await person(B, { roleId: B.roles.superAdmin });
        const { desk, refreshToken, link } = await prepared(B);
        mails.length = 0;
        const res = await send(
          'put',
          sa,
          `/staff/${desk.id}`,
          promote(B, B.roles[role], {
            confirmEmail: ` ${desk.email.toUpperCase()} `,
            askNewPassword: true,
          }),
        );
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ status: 'INVITED', activationSent: true });
        expect(mails).toEqual([{ kind: 'ACTIVATION', userId: desk.id }]);
        expect((await login(B, desk.email)).status).toBe(401);
        expect((await http().post('/auth/refresh').send({ refreshToken })).status).toBe(401);
        expect(
          (await http().post('/auth/reset-password').send({ token: link, newPassword: PASSWORD }))
            .status,
        ).toBe(400);
        const line = await owner.auditLog.findFirstOrThrow({
          where: { tenantId: B.tenant, action: 'STAFF_CHANGE', entityId: desk.id },
        });
        expect(line.metadata).toMatchObject({ promoted: true, newPassword: true });
        expect(JSON.stringify(line)).not.toContain(desk.email);
      },
    );

    it('an access token from before the promotion cannot change accounts', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const desk = await person(B, { roleId: B.roles.desk });
      const other = await person(B, { roleId: B.roles.superAdmin });
      expect(
        (
          await send(
            'put',
            sa,
            `/staff/${desk.id}`,
            promote(B, B.roles.superAdmin, { confirmEmail: desk.email, askNewPassword: true }),
          )
        ).status,
      ).toBe(200);
      mails.length = 0;
      const before = await snapshot(B, other.id);
      const attempts: Array<[Method, string, unknown]> = [
        ['post', '/staff', newBody(B, B.roles.superAdmin)],
        ['post', `/staff/${other.id}/deactivate`, {}],
        ['put', `/staff/${other.id}`, { email: `mine.${stamp}@example.test` }],
        ['post', '/account/email/request', { email: `mine.${stamp}@example.test` }],
        ['post', '/account/email/confirm', { code: '123456' }],
        ['post', '/account/password/request', { email: desk.email }],
        ['post', '/account/password/confirm', { code: '123456', newPassword: PASSWORD }],
      ];
      for (const [method, url, body] of attempts) {
        const res = await send(method, desk, url, body);
        expect({ url, status: res.status }).toEqual({ url, status: 401 });
      }
      expect(await snapshot(B, other.id)).toEqual(before);
      expect(mails).toEqual([]);
    });

    it('from Admin to Super Admin too; a switched-off person gets no link', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const admin = await person(B, { roleId: B.roles.admin, isActive: false });
      const res = await send(
        'put',
        sa,
        `/staff/${admin.id}`,
        promote(B, B.roles.superAdmin, { confirmEmail: admin.email, askNewPassword: true }),
      );
      expect(res.status).toBe(200);
      expect(res.body.activationSent).toBeUndefined();
      expect(mails).toEqual([]);
      expect((await snapshot(B, admin.id)).user).toMatchObject({ passwordChangedAt: null });
    });

    it('a change that raises nobody keeps the password and the session', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const { desk, refreshToken } = await prepared(B);
      mails.length = 0;
      expect((await send('put', sa, `/staff/${desk.id}`, { phone: '9555555555' })).status).toBe(
        200,
      );
      expect(
        (await send('put', sa, `/staff/${desk.id}`, promote(B, B.roles.desk, {}))).status,
      ).toBe(200);
      const admin = await person(B, { roleId: B.roles.admin });
      // same level again (a role edit of an Admin, a demotion): no confirmation, no new link
      for (const roleId of [B.roles.userManager, B.roles.desk]) {
        const res = await send('put', sa, `/staff/${admin.id}`, promote(B, roleId, {}));
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('ACTIVE');
      }
      expect(mails).toEqual([]);
      expect((await login(B, desk.email)).status).toBe(200);
      expect((await http().post('/auth/refresh').send({ refreshToken })).status).toBe(200);
    });
  });

  describe('addresses with _ and % never reach another person', () => {
    it('at sign-in and at Forgot password', async () => {
      const victim = await person(B, {
        roleId: B.roles.desk,
        email: `ravixkumar.${stamp}@example.test`,
      });
      for (const probe of [
        `ravi_kumar.${stamp}@example.test`,
        `ravi%.${stamp}@example.test`,
        `%@example.test`,
      ]) {
        mails.length = 0;
        await redis.clearPrefixKeys();
        const asked = await http()
          .post('/auth/forgot-password')
          .send({ accessCode: B.accessCode, email: probe });
        // the right password of the person the wildcard would have found
        const signedIn = await login(B, probe);
        expect({ probe, mails, signedIn: signedIn.status >= 400 }).toEqual({
          probe,
          mails: [],
          signedIn: true,
        });
        expect(asked.status).toBeLessThan(500);
      }
      // and an address that only looks like one in use is free to take
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const made = await send(
        'post',
        sa,
        '/staff',
        newBody(B, B.roles.desk, `ravi_kumar.${stamp}@example.test`),
      );
      expect(made.status).toBe(201);
      mails.length = 0;
      expect((await login(B, victim.email)).status).toBe(200);
    });
  });

  describe('every write route of /staff is covered', () => {
    it('has no route this file does not know about', () => {
      const proto = StaffController.prototype as unknown as Record<string, object>;
      const routes = Object.getOwnPropertyNames(proto)
        .map((name) => proto[name]!)
        .filter((handler) => Reflect.hasMetadata(METHOD_METADATA, handler))
        .map((handler) => ({
          method: RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number],
          path: Reflect.getMetadata(PATH_METADATA, handler) as string,
        }))
        .filter((r) => r.method !== 'GET')
        .map((r) => `${r.method} ${r.path}`)
        .sort();
      // a new one belongs here AND behind account-guard.ts, with its refused cases above
      expect(routes).toEqual(
        [
          'POST /',
          'PUT code-format',
          'PUT :id',
          'POST :id/deactivate',
          'POST :id/reactivate',
          'POST :id/resend-invite',
          'POST :id/reset-password',
        ].sort(),
      );
    });
  });
});
