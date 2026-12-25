/**
 * docs/security/protect-super-admin-plan.md, steps 1 and 2: nobody but a Super Admin changes a Super
 * Admin or an Admin, on the Staff, Roles and Doctors screens. The existing staff tests never act as a
 * wide Admin against a Super Admin; these do.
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
import { makePng } from '../images/image-test.util';
import { MAIL_PROVIDER, type MailMessage } from '../mail/mail.provider';
import { STORAGE_SERVICE, type StorageService } from '../storage/storage.service';
import { RolesController, StaffController } from './staff.controller';
import * as accountGuard from './account-guard';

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
    /** every account and role code, without being the Super Admin */
    deputy: string;
    desk: string;
  };
};

type Person = { id: string; code: string; email: string; name: string; token: string };

const PASSWORD = 'Zq7!verylongpassword';

describe('protecting the Super Admin and Admin accounts (HTTP)', () => {
  jest.setTimeout(300_000);
  const owner = createOwnerPrisma();
  const mails: Array<{ kind: string; userId: string }> = [];
  /** what goes straight to a mailbox (the notice of a changed address) */
  const outbox: MailMessage[] = [];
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
    const opd = await owner.module.upsert({
      where: { code: 'OPD' },
      create: { code: 'OPD', name: 'Outpatient' },
      update: { isActive: true },
    });
    await owner.hospitalModuleSubscription.create({ data: { tenantId: tenant, moduleId: opd.id } });
    for (const b of hospital.branches) {
      await owner.branchModule.create({
        data: { tenantId: tenant, branchId: b.id, moduleId: opd.id, enabledByIndigo: true },
      });
    }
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
        deputy: await custom('CUSTOM_DEPUTY', [
          'user.read',
          'user.write',
          'role.read',
          'role.write',
        ]),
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
      .overrideProvider(MAIL_PROVIDER)
      .useValue({ send: async (m: MailMessage) => void outbox.push(m) })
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
    outbox.length = 0;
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

  // --------------------------------------------------------------------------------- step 2

  const roleRow = async (roleId: string) => {
    const row = await owner.role.findUniqueOrThrow({
      where: { id: roleId },
      include: { permissions: { where: { isActive: true }, select: { permissionId: true } } },
    });
    return {
      name: row.name,
      description: row.description,
      isActive: row.isActive,
      permissions: row.permissions.map((p) => p.permissionId).sort(),
    };
  };
  const roleCount = (h: Hospital) => owner.role.count({ where: { tenantId: h.tenant } });

  /** A custom role made straight in the database, for one test only. */
  async function newRole(h: Hospital, codes: string[]): Promise<string> {
    seq += 1;
    const role = await owner.role.create({
      data: { tenantId: h.tenant, code: `CUSTOM_T${seq}`, name: `Test role ${seq}` },
    });
    const perms = await owner.permission.findMany({ where: { code: { in: codes } } });
    await owner.rolePermission.createMany({
      data: perms.map((p) => ({ tenantId: h.tenant, roleId: role.id, permissionId: p.id })),
    });
    return role.id;
  }

  /** Holds every account and role code in the whole hospital, and is not the Super Admin. */
  const deputy = () => person(B, { roleId: B.roles.deputy, wholeHospital: true });

  const version = async (userId: string) =>
    (await owner.user.findUniqueOrThrow({ where: { id: userId } })).tokenVersion;

  /** Another write has reached a lock the open transaction holds. */
  async function someoneWaits(): Promise<void> {
    for (let tries = 0; tries < 400; tries += 1) {
      const [row] = await owner.$queryRaw<Array<{ n: number }>>`
        SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`;
      if (row!.n > 0) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    throw new Error('nothing waited: the two writes did not overlap');
  }

  describe('G on /roles: only a Super Admin makes or changes a role with an Admin power', () => {
    async function refusedWithOneLine(
      actor: Person,
      run: () => PromiseLike<Loose>,
      reason: string,
    ) {
      const lines = (await failures(B, actor)).length;
      refused(await run(), reason);
      const after = await failures(B, actor);
      expect(after.length).toBe(lines + 1);
      expect(after.at(-1)!.metadata).toMatchObject({ reason });
    }

    it('refuses creating one, also under a name already used, and makes nothing', async () => {
      const actor = await deputy();
      const used = (await roleRow(B.roles.desk)).name;
      for (const code of ['user.write', 'role.write']) {
        for (const name of [`Helper ${code}`, used]) {
          const count = await roleCount(B);
          await refusedWithOneLine(
            actor,
            () => send('post', actor, '/roles', { name, permissionCodes: [code] }),
            'ONLY_SUPER_ADMIN_MAKES_ADMIN',
          );
          expect(await roleCount(B)).toBe(count);
        }
      }
    });

    it('refuses every change to a role that holds one, so nobody can strip it', async () => {
      const actor = await deputy();
      for (const code of ['user.write', 'role.write']) {
        const roleId = await newRole(B, [code, 'patients.registry.read']);
        const held = await person(B, { roleId });
        for (const [method, url, body] of [
          ['put', `/roles/${roleId}`, { name: 'Renamed by someone else' }],
          ['put', `/roles/${roleId}`, { description: 'New words' }],
          ['put', `/roles/${roleId}`, { permissionCodes: ['patients.registry.read'] }],
          ['post', `/roles/${roleId}/deactivate`, {}],
          ['post', `/roles/${roleId}/reactivate`, {}],
        ] as Array<[Method, string, unknown]>) {
          const before = await roleRow(roleId);
          await refusedWithOneLine(
            actor,
            () => send(method, actor, url, body),
            'ADMIN_ROLE_PROTECTED',
          );
          expect(await roleRow(roleId)).toEqual(before);
        }
        expect(await version(held.id)).toBe(0);
      }
      // the person's own Admin role is one of them
      await refusedWithOneLine(
        actor,
        () => send('put', actor, `/roles/${B.roles.deputy}`, { name: 'My own role' }),
        'ADMIN_ROLE_PROTECTED',
      );
    });

    it('refuses adding one to an ordinary role that people hold; nobody is signed out', async () => {
      const actor = await deputy();
      const roleId = await newRole(B, ['patients.registry.read']);
      const holder = await person(B, { roleId });
      const before = await roleRow(roleId);
      await refusedWithOneLine(
        actor,
        () =>
          send('put', actor, `/roles/${roleId}`, {
            permissionCodes: ['patients.registry.read', 'user.write'],
          }),
        'ONLY_SUPER_ADMIN_MAKES_ADMIN',
      );
      expect(await roleRow(roleId)).toEqual(before);
      expect(await version(holder.id)).toBe(0);
    });

    it('lets the same person make, change and switch ordinary roles', async () => {
      const actor = await deputy();
      const made = await send('post', actor, '/roles', {
        name: 'Ward helper',
        permissionCodes: ['patients.registry.read'],
      });
      expect(made.status).toBe(201);
      const url = `/roles/${made.body.id}`;
      expect((await send('put', actor, url, { name: 'Ward helper two' })).status).toBe(200);
      expect((await send('post', actor, `${url}/deactivate`)).status).toBe(200);
      expect((await send('post', actor, `${url}/reactivate`)).status).toBe(200);
    });

    it('says which roles are locked, and that only the Super Admin may tick the powers', async () => {
      const actor = await deputy();
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const read = async (who: Person) =>
        (
          await http()
            .get('/roles')
            .set({ Authorization: `Bearer ${who.token}` })
        ).body;
      const forDeputy = await read(actor);
      expect(forDeputy.canMakeAdminRoles).toBe(false);
      const locked = (body: Loose, id: string) =>
        body.items.find((r: Loose) => r.id === id).locked as boolean;
      expect(locked(forDeputy, B.roles.userManager)).toBe(true);
      expect(locked(forDeputy, B.roles.roleMaker)).toBe(true);
      expect(locked(forDeputy, B.roles.admin)).toBe(true);
      expect(locked(forDeputy, B.roles.desk)).toBe(false);
      const forSuper = await read(sa);
      expect(forSuper.canMakeAdminRoles).toBe(true);
      expect(forSuper.items.filter((r: Loose) => r.locked)).toEqual([]);
    });

    it('signs out the people a role edit makes into Admins, and nobody else', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const roleId = await newRole(B, ['patients.registry.read']);
      const holder = await person(B, { roleId });
      const already = await person(B, { roleId });
      await owner.roleAssignment.create({
        data: {
          tenantId: B.tenant,
          userId: already.id,
          roleId: B.roles.admin,
          scopeType: 'BRANCH',
        },
      });
      const outsider = await person(B, { roleId: B.roles.desk });
      const signedIn = await login(B, holder.email);
      expect(signedIn.status).toBe(200);
      const meWith = (token: string) =>
        http()
          .get('/auth/me')
          .set({ Authorization: `Bearer ${token}` });
      expect((await meWith(signedIn.body.accessToken)).status).toBe(200);

      const codes = ['patients.registry.read', 'user.read', 'user.write'];
      const res = await send('put', sa, `/roles/${roleId}`, { permissionCodes: codes });
      expect(res.status).toBe(200);

      expect([
        await version(holder.id),
        await version(already.id),
        await version(outsider.id),
        await version(sa.id),
      ]).toEqual([1, 0, 0, 0]);
      expect((await meWith(signedIn.body.accessToken)).status).toBe(401);
      expect((await meWith(holder.token)).status).toBe(401);
      expect(
        (await http().post('/auth/refresh').send({ refreshToken: signedIn.body.refreshToken }))
          .status,
      ).toBe(401);
      // the password is kept: they sign in again and are an Admin now
      expect((await login(B, holder.email)).status).toBe(200);
      const line = await owner.auditLog.findFirstOrThrow({
        where: { tenantId: B.tenant, action: 'ROLE_CHANGE', entityId: roleId },
      });
      expect(line.metadata).toMatchObject({ signedOut: 1 });

      // taking the power away again signs nobody out: rights are read on every request
      const back = await send('put', sa, `/roles/${roleId}`, {
        permissionCodes: ['patients.registry.read'],
      });
      expect(back.status).toBe(200);
      expect(await version(holder.id)).toBe(1);
    });

    it('waits for a staff write that is giving the role, and signs that person out too', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const roleId = await newRole(B, ['patients.registry.read']);
      const late = await person(B, { roleId: B.roles.desk });
      let pending: Promise<Loose> | undefined;
      await owner.$transaction(
        async (tx) => {
          // what a staff write does: the hospital's lock, then the assignment
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`staff|${B.tenant}`}, 0))`;
          await tx.roleAssignment.create({
            data: { tenantId: B.tenant, userId: late.id, roleId, scopeType: 'BRANCH' },
          });
          pending = Promise.resolve(
            send('put', sa, `/roles/${roleId}`, {
              permissionCodes: ['patients.registry.read', 'role.write'],
            }),
          );
          await someoneWaits();
        },
        { timeout: 30_000 },
      );
      expect((await pending!).status).toBe(200);
      expect(await version(late.id)).toBe(1);
    });

    it('has no write route this file does not know about', () => {
      const proto = RolesController.prototype as unknown as Record<string, object>;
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
        ['POST /', 'PUT :id', 'POST :id/deactivate', 'POST :id/reactivate'].sort(),
      );
    });
  });

  describe("P on the Doctors screen: a Super Admin's or Admin's details and signature", () => {
    async function doctor(h: Hospital, make: Make): Promise<Person & { profile: string }> {
      const who = await person(h, make);
      const profile = await owner.doctorProfile.create({
        data: { tenantId: h.tenant, userId: who.id, code: `D${seq}-${stamp}`, department: 'ENT' },
      });
      return { ...who, profile: profile.id };
    }
    const picture = (who: Person, profile: string) =>
      http()
        .put(`/doctor-profiles/${profile}/signature`)
        .set({ Authorization: `Bearer ${who.token}` })
        .attach('file', makePng(240, 80, 200), { filename: 's.png', contentType: 'image/png' });
    const stored = (profile: string) =>
      owner.storedImage.findMany({
        where: { doctorProfileId: profile },
        select: { id: true, isCurrent: true },
        orderBy: { id: 'asc' },
      });
    const details = (profile: string) =>
      owner.doctorProfile.findUniqueOrThrow({ where: { id: profile } });

    it('refuses an Admin every write, with one log line that names nobody', async () => {
      const sa = await doctor(B, { roleId: B.roles.superAdmin });
      const otherAdmin = await doctor(B, { roleId: B.roles.admin });
      const manager = await doctor(B, { roleId: B.roles.userManager });
      const admin = await person(B, { roleId: B.roles.admin });
      for (const [target, reason] of [
        [sa, 'SUPER_ADMIN_PROTECTED'],
        [otherAdmin, 'ADMIN_PROTECTED'],
        [manager, 'ADMIN_PROTECTED'],
      ] as const) {
        expect((await picture(sa, target.profile)).status).toBe(200);
        const before = {
          details: await details(target.profile),
          pictures: await stored(target.profile),
        };
        for (const [what, run] of [
          [
            'details',
            () =>
              send('put', admin, `/doctor-profiles/${target.profile}`, {
                printedName: 'Dr. Thief',
              }),
          ],
          ['signature', () => picture(admin, target.profile)],
          [
            'remove signature',
            () => send('post', admin, `/doctor-profiles/${target.profile}/signature/remove`),
          ],
        ] as Array<[string, () => PromiseLike<Loose>]>) {
          const lines = (await failures(B, admin)).length;
          const res = await run();
          expect({ what, status: res.status, reason: res.body.reason }).toEqual({
            what,
            status: 409,
            reason,
          });
          const after = await failures(B, admin);
          expect({ what, lines: after.length }).toEqual({ what, lines: lines + 1 });
          expect(after.at(-1)!).toMatchObject({
            entityId: target.profile,
            entityLabel: target.code,
          });
          expect(JSON.stringify(after.at(-1))).not.toContain('Thief');
        }
        expect(await details(target.profile)).toEqual(before.details);
        expect(await stored(target.profile)).toEqual(before.pictures);
      }
    });

    it('lets the Super Admin, and the doctor, do it; an Admin still manages ordinary doctors', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const admin = await doctor(B, { roleId: B.roles.admin });
      const desk = await doctor(B, { roleId: B.roles.desk });
      for (const [actor, target] of [
        [sa, admin],
        [admin, admin],
        [admin, desk],
      ] as const) {
        const url = `/doctor-profiles/${target.profile}`;
        expect((await send('put', actor, url, { printedName: 'Dr. A. Rao' })).status).toBe(200);
        expect((await picture(actor, target.profile)).status).toBe(200);
        expect((await send('post', actor, `${url}/signature/remove`)).status).toBe(200);
      }
    });

    it("leaves timings and leave of a protected doctor open to an Admin (that is the clinic's work)", async () => {
      const sa = await doctor(B, { roleId: B.roles.superAdmin });
      const admin = await person(B, { roleId: B.roles.admin });
      const res = await send('put', admin, `/opd/doctors/${sa.profile}/availability/switch`, {
        availabilityOn: false,
      });
      expect(res.status).toBe(200);
    });

    it('marks the locked rows of the list', async () => {
      const sa = await doctor(B, { roleId: B.roles.superAdmin });
      const admin = await doctor(B, { roleId: B.roles.admin });
      const desk = await doctor(B, { roleId: B.roles.desk });
      const rows = async (who: Person) => {
        const res = await http()
          .get('/doctor-profiles')
          .set({ Authorization: `Bearer ${who.token}` });
        expect(res.status).toBe(200);
        return (id: string) => res.body.items.find((d: Loose) => d.id === id).locked as boolean;
      };
      const forAdmin = await rows(admin);
      expect([forAdmin(sa.profile), forAdmin(admin.profile), forAdmin(desk.profile)]).toEqual([
        true,
        false,
        false,
      ]);
      const forSuper = await rows(sa);
      expect([forSuper(sa.profile), forSuper(admin.profile), forSuper(desk.profile)]).toEqual([
        false,
        false,
        false,
      ]);
    });

    it('stays "not found" for a protected doctor of another branch, and logs no code', async () => {
      const oneBranch = await person(A, { roleId: A.roles.admin });
      const east = await doctor(A, { roleId: A.roles.admin, branches: [A.east] });
      const res = await send('put', oneBranch, `/doctor-profiles/${east.profile}`, {
        printedName: 'Dr. Thief',
      });
      expect(res.status).toBe(404);
      expect((await failures(A, oneBranch)).map((l) => l.entityLabel)).toEqual([null]);
    });

    it('waits for a staff write that is making the doctor an Admin, and is then refused', async () => {
      const admin = await person(B, { roleId: B.roles.admin });
      const target = await doctor(B, { roleId: B.roles.desk });
      const before = await details(target.profile);
      let pending: Promise<Loose> | undefined;
      await owner.$transaction(
        async (tx) => {
          // what a staff write does: the hospital's lock, then the assignment
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`staff|${B.tenant}`}, 0))`;
          await tx.roleAssignment.create({
            data: {
              tenantId: B.tenant,
              userId: target.id,
              roleId: B.roles.admin,
              scopeType: 'BRANCH',
            },
          });
          pending = Promise.resolve(
            send('put', admin, `/doctor-profiles/${target.profile}`, {
              printedName: 'Dr. Thief',
            }),
          );
          await someoneWaits();
        },
        { timeout: 30_000 },
      );
      const res = await pending!;
      expect({ status: res.status, reason: res.body.reason }).toEqual({
        status: 409,
        reason: 'ADMIN_PROTECTED',
      });
      expect(await details(target.profile)).toEqual(before);
    });

    it('a doctor made an Admin while the picture is being uploaded keeps theirs', async () => {
      const admin = await person(B, { roleId: B.roles.admin });
      const target = await doctor(B, { roleId: B.roles.desk });
      const storage = app.get<StorageService>(STORAGE_SERVICE);
      const put = storage.put.bind(storage);
      const spy = jest.spyOn(storage, 'put').mockImplementation(async (...args) => {
        await owner.roleAssignment.create({
          data: {
            tenantId: B.tenant,
            userId: target.id,
            roleId: B.roles.admin,
            scopeType: 'BRANCH',
          },
        });
        return put(...args);
      });
      try {
        const res = await picture(admin, target.profile);
        expect({ status: res.status, reason: res.body.reason }).toEqual({
          status: 409,
          reason: 'ADMIN_PROTECTED',
        });
        expect(await stored(target.profile)).toEqual([]);
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('the database refuses too, when a route forgets its check', () => {
    afterEach(() => jest.restoreAllMocks());

    /** The guard with its P rule forgotten: the person is read and handed on. */
    const forgetP = () =>
      jest.spyOn(accountGuard, 'guardTarget').mockImplementation(async (tx, input) =>
        tx.user.findFirstOrThrow({
          where: { id: input.id, tenantId: input.actor.tenantId },
          include: accountGuard.USER_INCLUDE,
        }),
      );

    async function expectOneRefusal(actor: Person, reason: string, call: () => Promise<Loose>) {
      const lines = (await failures(B, actor)).length;
      refused(await call(), reason);
      const after = await failures(B, actor);
      expect(after).toHaveLength(lines + 1);
      expect(after[after.length - 1]!.metadata).toMatchObject({ reason });
      expect(mails).toEqual([]);
      expect(outbox).toEqual([]);
    }

    it('an Admin against the Super Admin: the same 409 and one line, nothing changed', async () => {
      const sa = await person(B, { roleId: B.roles.superAdmin });
      const admin = await person(B, { roleId: B.roles.admin });
      const spy = forgetP();
      const writes: Array<[Method, string, unknown]> = [
        ['put', `/staff/${sa.id}`, { email: `thief2.${stamp}@example.test` }],
        ['put', `/staff/${sa.id}`, { name: 'Taken Over' }],
        ['put', `/staff/${sa.id}`, { branchIds: [B.main], roles: [{ roleId: B.roles.desk }] }],
        ['post', `/staff/${sa.id}/deactivate`, {}],
      ];
      const before = await snapshot(B, sa.id);
      for (const [method, url, body] of writes) {
        await expectOneRefusal(admin, 'SUPER_ADMIN_PROTECTED', () =>
          send(method, admin, url, body),
        );
      }
      expect(spy).toHaveBeenCalled();
      expect(await snapshot(B, sa.id)).toEqual(before);
    });

    it('an Admin adding or promoting to an Admin', async () => {
      const admin = await person(B, { roleId: B.roles.admin });
      const desk = await person(B, { roleId: B.roles.desk });
      jest.spyOn(accountGuard, 'guardRoles').mockResolvedValue(undefined);
      const before = await snapshot(B, desk.id);
      await expectOneRefusal(admin, 'ONLY_SUPER_ADMIN_MAKES_ADMIN', () =>
        send('post', admin, '/staff', newBody(B, B.roles.userManager)),
      );
      await expectOneRefusal(admin, 'ONLY_SUPER_ADMIN_MAKES_ADMIN', () =>
        send('put', admin, `/staff/${desk.id}`, {
          branchIds: [B.main],
          roles: [{ roleId: B.roles.userManager }],
          confirmEmail: desk.email,
        }),
      );
      expect(await snapshot(B, desk.id)).toEqual(before);
    });

    it('a role given an Admin power, or an Admin role changed, by someone else', async () => {
      const actor = await deputy();
      const ordinary = await newRole(B, ['patients.registry.read']);
      const adminRole = await newRole(B, ['user.read', 'user.write']);
      jest.spyOn(accountGuard, 'guardRoleChange').mockImplementation(() => undefined);
      const before = [await roleRow(ordinary), await roleRow(adminRole)];
      await expectOneRefusal(actor, 'ONLY_SUPER_ADMIN_MAKES_ADMIN', () =>
        send('put', actor, `/roles/${ordinary}`, {
          permissionCodes: ['patients.registry.read', 'user.write'],
        }),
      );
      await expectOneRefusal(actor, 'ADMIN_ROLE_PROTECTED', () =>
        send('put', actor, `/roles/${adminRole}`, { permissionCodes: ['user.read'] }),
      );
      await expectOneRefusal(actor, 'ADMIN_ROLE_PROTECTED', () =>
        send('post', actor, `/roles/${adminRole}/deactivate`),
      );
      expect([await roleRow(ordinary), await roleRow(adminRole)]).toEqual(before);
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
