/**
 * docs/security/protect-super-admin-plan.md, step 3 (rule K): when a password or an email address
 * changes, or a person is switched off, older links and sign-ins stop working.
 */
import 'reflect-metadata';
import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createOwnerPrisma } from '../../database/db-test.util';
import { ensureSystemRolesForTenant } from '../../../prisma/seeds/reference';
import { HqPrismaService } from '../../database/hq-prisma.service';
import { TenantDb } from '../../database/tenant-db';
import { MailProcessor } from '../mail/mail.processor';
import { MAIL_PROVIDER, type MailMessage } from '../mail/mail.provider';
import { MailService } from '../mail/mail.service';
import { AuthRedisService } from './auth-redis.service';
import type { ActionTokenService } from './action-token.service';
import type { PasswordService } from './password.service';
import type { TokenService } from './token.service';

loadEnv({ path: path.resolve(process.cwd(), '../../.env') });
loadEnv({ path: path.resolve(process.cwd(), '.env') });

function testUrl(envKey: string, owner = false): string {
  const raw = process.env[envKey];
  if (!raw) {
    throw new Error(`${envKey} is required for the link tests`);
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
  AUTH_IP_RATE_LIMIT_PER_MIN: '1000',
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
type Hospital = {
  tenant: string;
  main: string;
  accessCode: string;
  superAdmin: string;
  desk: string;
};
type Person = { id: string; code: string; email: string; token: string };

const PASSWORD = 'Zq7!verylongpassword';
const NEW_PASSWORD = 'Vm4!anothergoodpassword';

describe('links and sessions after a password or address changes (HTTP)', () => {
  jest.setTimeout(300_000);
  const owner = createOwnerPrisma();
  const outbox: MailMessage[] = [];
  let app: INestApplication;
  let tokenService: TokenService;
  let actionTokens: ActionTokenService;
  let passwords: PasswordService;
  let redis: AuthRedisService;
  let passwordHash = '';
  let hqAdmin = '';
  const stamp = Date.now();
  let seq = 0;
  let A: Hospital;
  let B: Hospital;

  async function seedHospital(label: string): Promise<Hospital> {
    const hospital = await owner.hospital.create({
      data: {
        code: `LS_${label}_${stamp}`,
        name: `Links ${label}`,
        isTest: true,
        branches: {
          create: [
            {
              code: 'MAIN',
              name: 'Main Branch',
              isMain: true,
              accessCode: `ls-${label}-${stamp}`.toLowerCase(),
            },
          ],
        },
      },
      include: { branches: true },
    });
    const system = await ensureSystemRolesForTenant(owner, hospital.id);
    const desk = await owner.role.create({
      data: { tenantId: hospital.id, code: 'CUSTOM_DESK', name: `Desk ${label}` },
    });
    return {
      tenant: hospital.id,
      main: hospital.branches[0]!.id,
      accessCode: hospital.branches[0]!.accessCode,
      superAdmin: system.superAdminRoleId,
      desk: desk.id,
    };
  }

  async function person(
    h: Hospital,
    role: 'superAdmin' | 'desk' = 'desk',
    over: Record<string, unknown> = {},
  ): Promise<Person> {
    seq += 1;
    const user = await owner.user.create({
      data: {
        tenantId: h.tenant,
        code: `L${seq}-${stamp}`,
        email: `ls${seq}.${stamp}@example.test`,
        displayName: `Person Number${seq}`,
        passwordHash,
        mustChangePassword: false,
        passwordChangedAt: new Date(),
        ...over,
      },
    });
    await owner.userBranch.create({
      data: { tenantId: h.tenant, userId: user.id, branchId: h.main },
    });
    const wide = role === 'superAdmin';
    const assignment = await owner.roleAssignment.create({
      data: {
        tenantId: h.tenant,
        userId: user.id,
        roleId: h[role],
        scopeType: wide ? 'HOSPITAL' : 'BRANCH',
      },
    });
    if (!wide) {
      await owner.roleAssignmentBranch.create({
        data: { tenantId: h.tenant, assignmentId: assignment.id, branchId: h.main },
      });
    }
    return {
      id: user.id,
      code: user.code,
      email: user.email,
      token: tokenService.signHospitalAccess({
        tenantId: h.tenant,
        userId: user.id,
        branchId: h.main,
      }),
    };
  }

  beforeAll(async () => {
    const { AppModule } = await import('../../app.module');
    const { TokenService: Tokens } = await import('./token.service');
    const { ActionTokenService: ActionTokens } = await import('./action-token.service');
    const { PasswordService: Passwords } = await import('./password.service');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService)
      .useValue({ enqueue: async () => undefined, onModuleDestroy: async () => undefined })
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
    tokenService = app.get(Tokens);
    actionTokens = app.get(ActionTokens);
    passwords = app.get(Passwords);
    redis = app.get(AuthRedisService);
    redis.setKeyPrefix(`ls-test-${stamp}:`);
    passwordHash = await passwords.hash(PASSWORD);
    A = await seedHospital('A');
    B = await seedHospital('B');
    hqAdmin = (
      await owner.hqUser.create({
        data: {
          email: `ls-hq-${stamp}@example.test`,
          displayName: 'Links HQ',
          passwordHash,
          mustChangePassword: false,
          indigoRole: 'OWNER',
        },
      })
    ).id;
  });

  afterAll(async () => {
    await redis.clearPrefixKeys();
    await app.close();
    await owner.$disconnect();
  });

  beforeEach(async () => {
    outbox.length = 0;
    await redis.clearPrefixKeys();
  });

  const http = () => request(app.getHttpServer());
  const get = (token: string, url: string) =>
    http()
      .get(url)
      .set({ Authorization: `Bearer ${token}` });
  const post = (token: string, url: string, body: unknown = {}) =>
    http()
      .post(url)
      .set({ Authorization: `Bearer ${token}` })
      .send(body as object);
  const put = (token: string, url: string, body: unknown) =>
    http()
      .put(url)
      .set({ Authorization: `Bearer ${token}` })
      .send(body as object);
  const login = (h: Hospital, email: string, password = PASSWORD) =>
    http().post('/auth/hospital/login').send({ accessCode: h.accessCode, email, password });
  const refresh = (refreshToken: string) => http().post('/auth/refresh').send({ refreshToken });

  async function signIn(h: Hospital, email: string, password = PASSWORD) {
    const res = await login(h, email, password);
    expect(res.status).toBe(200);
    return { access: res.body.accessToken as string, refresh: res.body.refreshToken as string };
  }

  const link = async (
    h: Hospital,
    who: Person,
    purpose: 'ACTIVATION' | 'PASSWORD_RESET',
  ): Promise<string> =>
    (
      await actionTokens.createHospitalToken({
        tenantId: h.tenant,
        userId: who.id,
        purpose,
        requestId: 'ls-test',
      })
    ).rawToken;
  const bothLinks = async (h: Hospital, who: Person) => ({
    reset: await link(h, who, 'PASSWORD_RESET'),
    activation: await link(h, who, 'ACTIVATION'),
  });
  const unused = (userId: string) =>
    owner.authActionToken.count({ where: { userId, usedAt: null } });
  const useLink = (route: 'reset-password' | 'activate', token: string) =>
    http().post(`/auth/${route}`).send({ token, newPassword: 'Kp9!yetanotherpassword' });
  const stored = (userId: string) => owner.user.findUniqueOrThrow({ where: { id: userId } });
  const liveSessions = (userId: string) =>
    owner.authSession.count({ where: { userId, revokedAt: null } });
  const code = () => /\b(\d{4,10})\b/.exec(outbox.at(-1)!.subject)![1]!;

  const hqReset = (h: Hospital, userId: string) =>
    post(
      tokenService.signHqAccess({ userId: hqAdmin }),
      `/indigo/hospitals/${h.tenant}/super-admins/${userId}/reset`,
    );

  /** Every way a password of a hospital person changes. */
  const PASSWORD_PATHS: Array<{
    name: string;
    role: 'superAdmin' | 'desk';
    over?: Record<string, unknown>;
    /** The kind of link this way uses up: a second one of that kind would cancel it. */
    consumes?: 'PASSWORD_RESET' | 'ACTIVATION';
    /** Gets what it needs first, and returns the request that changes the password. */
    prepare: (h: Hospital, who: Person) => Promise<() => PromiseLike<Loose>>;
    status: number;
  }> = [
    {
      name: 'My profile',
      role: 'desk',
      prepare: async (_h, who) => {
        await post(who.token, '/account/password/request', { email: who.email });
        const typed = code();
        return () =>
          post(who.token, '/account/password/confirm', { code: typed, newPassword: NEW_PASSWORD });
      },
      status: 200,
    },
    {
      name: 'change password',
      role: 'desk',
      prepare: async (h, who) => {
        const { access } = await signIn(h, who.email);
        return () =>
          post(access, '/auth/change-password', {
            currentPassword: PASSWORD,
            newPassword: NEW_PASSWORD,
          });
      },
      status: 200,
    },
    {
      name: 'the forced change',
      role: 'desk',
      over: { mustChangePassword: true },
      prepare: async (h, who) => {
        const res = await login(h, who.email);
        expect(res.body.mustChangePassword).toBe(true);
        return () =>
          post(res.body.accessToken, '/auth/change-password', {
            currentPassword: PASSWORD,
            newPassword: NEW_PASSWORD,
          });
      },
      status: 200,
    },
    {
      name: 'a reset link',
      role: 'desk',
      consumes: 'PASSWORD_RESET',
      prepare: async (h, who) => {
        const token = await link(h, who, 'PASSWORD_RESET');
        return () => useLink('reset-password', token);
      },
      status: 204,
    },
    {
      name: 'an activation link',
      role: 'desk',
      consumes: 'ACTIVATION',
      over: { passwordChangedAt: null, mustChangePassword: true },
      prepare: async (h, who) => {
        const token = await link(h, who, 'ACTIVATION');
        return () => useLink('activate', token);
      },
      status: 204,
    },
    {
      name: 'the Indigo reset of a Super Admin',
      role: 'superAdmin',
      prepare: async (h, who) => () => hqReset(h, who.id),
      status: 200,
    },
  ];

  describe('a new password cancels every unused link', () => {
    it.each(PASSWORD_PATHS)('by $name', async ({ role, over, consumes, prepare, status }) => {
      const who = await person(A, role, over);
      const other = await person(A);
      await bothLinks(A, other);
      const change = await prepare(A, who);
      // the other links the person has lying around
      const lying: Array<['reset-password' | 'activate', string]> = [];
      if (consumes !== 'PASSWORD_RESET') {
        lying.push(['reset-password', await link(A, who, 'PASSWORD_RESET')]);
      }
      if (consumes !== 'ACTIVATION') {
        lying.push(['activate', await link(A, who, 'ACTIVATION')]);
      }
      const res = await change();
      expect(res.status).toBe(status);
      expect(await unused(who.id)).toBe(0);
      for (const [route, token] of lying) {
        expect((await useLink(route, token)).status).toBe(400);
      }
      // nobody else's
      expect(await unused(other.id)).toBe(2);
    });
  });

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

  /**
   * Runs the real mail job up to the point where it has written its link and not yet committed, then
   * starts `change`, lets the job finish once `change` is waiting for it, and returns its answer.
   */
  async function whileTheMailJobWrites<T>(
    h: Hospital,
    who: Person,
    change: () => PromiseLike<T>,
    kind: 'ACTIVATION' | 'PASSWORD_RESET' = 'ACTIVATION',
  ): Promise<T> {
    let wrote!: () => void;
    let release!: () => void;
    const written = new Promise<void>((done) => (wrote = done));
    const gate = new Promise<void>((done) => (release = done));
    const slow = {
      createHospitalToken: async (
        ...args: Parameters<ActionTokenService['createHospitalToken']>
      ) => {
        const made = await actionTokens.createHospitalToken(...args);
        wrote();
        await gate;
        return made;
      },
      buildActivationLink: (raw: string) => actionTokens.buildActivationLink(raw),
      buildResetLink: (raw: string) => actionTokens.buildResetLink(raw),
    };
    const processor = new MailProcessor(
      slow as unknown as ActionTokenService,
      app.get(TenantDb),
      app.get(HqPrismaService),
      { send: async () => undefined },
      app.get(ConfigService),
    ) as Loose;
    const job = processor.process({
      data: { kind, tenantId: h.tenant, userId: who.id },
    }) as Promise<void>;
    await written;
    const pending = Promise.resolve(change());
    try {
      await someoneWaits();
    } finally {
      release();
      await job;
    }
    return pending;
  }

  describe('a link the mail job is writing at that moment is cancelled too', () => {
    it.each(PASSWORD_PATHS)('by $name', async ({ role, over, consumes, prepare, status }) => {
      const who = await person(A, role, over);
      const change = await prepare(A, who);
      const res = await whileTheMailJobWrites<Loose>(
        A,
        who,
        change,
        consumes === 'ACTIVATION' ? 'PASSWORD_RESET' : 'ACTIVATION',
      );
      expect(res.status).toBe(status);
      expect(await unused(who.id)).toBe(0);
    });

    it('when the person changes their own email', async () => {
      const who = await person(A);
      await post(who.token, '/account/email/request', {
        email: `moved${seq}.${stamp}@example.test`,
        currentPassword: PASSWORD,
      });
      const typed = code();
      const res = await whileTheMailJobWrites<Loose>(A, who, () =>
        post(who.token, '/account/email/confirm', { code: typed }),
      );
      expect(res.status).toBe(200);
      expect(await unused(who.id)).toBe(0);
    });
  });

  it('two links of one person used at the same moment: one password, not two', async () => {
    for (let turn = 0; turn < 3; turn += 1) {
      await redis.clearPrefixKeys();
      const who = await person(A);
      const links = await bothLinks(A, who);
      const results = await Promise.all([
        useLink('reset-password', links.reset),
        useLink('activate', links.activation),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([204, 400]);
      expect((await stored(who.id)).tokenVersion).toBe(1);
    }
  });

  describe('the Indigo reset of a Super Admin', () => {
    it('does not reset when the links cannot be cancelled first', async () => {
      const sa = await person(A, 'superAdmin');
      const old = await bothLinks(A, sa);
      const spy = jest
        .spyOn(app.get(TenantDb), 'withTenant')
        .mockRejectedValueOnce(new Error('the hospital database is away'));
      try {
        expect((await hqReset(A, sa.id)).status).toBe(500);
      } finally {
        spy.mockRestore();
      }
      expect(await stored(sa.id)).toMatchObject({ passwordHash, tokenVersion: 0 });
      expect((await useLink('reset-password', old.reset)).status).toBe(204);
    });

    it('cancels the links also when its transaction fails after the reset is saved', async () => {
      const sa = await person(A, 'superAdmin');
      const old = await bothLinks(A, sa);
      const tenantDb = app.get(TenantDb);
      const real = tenantDb.withTenant.bind(tenantDb) as TenantDb['withTenant'];
      const spy = jest.spyOn(tenantDb, 'withTenant').mockImplementationOnce((fn) =>
        real(async (tx) => {
          await fn(tx);
          throw new Error('not committed');
        }),
      );
      try {
        const res = await hqReset(A, sa.id);
        expect(res.status).toBe(200);
        expect(res.body.temporaryPassword).toBeTruthy();
      } finally {
        spy.mockRestore();
      }
      expect((await stored(sa.id)).passwordHash).not.toBe(passwordHash);
      expect((await useLink('reset-password', old.reset)).status).toBe(400);
      expect((await useLink('activate', old.activation)).status).toBe(400);
    });

    it('refused (not a Super Admin, or another hospital): no link is touched', async () => {
      const desk = await person(A);
      const sa = await person(A, 'superAdmin');
      await bothLinks(A, desk);
      await bothLinks(A, sa);
      expect((await hqReset(A, desk.id)).status).toBe(403);
      expect((await hqReset(B, sa.id)).status).toBe(403);
      expect([await unused(desk.id), await unused(sa.id)]).toEqual([2, 2]);
    });
  });

  describe('switched off and on again', () => {
    it('brings back no token, session or link from before', async () => {
      const sa = await person(A, 'superAdmin');
      const desk = await person(A);
      const old = await signIn(A, desk.email);
      const links = await bothLinks(A, desk);
      expect((await post(sa.token, `/staff/${desk.id}/deactivate`)).status).toBe(200);
      expect(await unused(desk.id)).toBe(0);
      expect((await post(sa.token, `/staff/${desk.id}/reactivate`)).status).toBe(200);
      for (const url of ['/auth/me', '/account/me']) {
        expect([url, (await get(old.access, url)).status]).toEqual([url, 401]);
      }
      expect((await refresh(old.refresh)).status).toBe(401);
      expect((await useLink('reset-password', links.reset)).status).toBe(400);
      expect((await useLink('activate', links.activation)).status).toBe(400);
      // the password is theirs: they sign in again
      expect((await get((await signIn(A, desk.email)).access, '/auth/me')).status).toBe(200);
    });

    it('a link made before the switch-off rule existed does not come back either', async () => {
      const sa = await person(A, 'superAdmin');
      const desk = await person(A, 'desk', { isActive: false });
      const links = await bothLinks(A, desk);
      expect((await post(sa.token, `/staff/${desk.id}/reactivate`)).status).toBe(200);
      expect((await useLink('reset-password', links.reset)).status).toBe(400);
    });

    it('switching on someone who is already on signs nobody out', async () => {
      const sa = await person(A, 'superAdmin');
      const desk = await person(A);
      const old = await signIn(A, desk.email);
      expect((await post(sa.token, `/staff/${desk.id}/reactivate`)).status).toBe(200);
      expect((await get(old.access, '/auth/me')).status).toBe(200);
      expect((await refresh(old.refresh)).status).toBe(200);
    });
  });

  describe('an address changed on the Staff screen', () => {
    it('signs the person out, cancels their links and tells the old address', async () => {
      const sa = await person(A, 'superAdmin');
      const desk = await person(A);
      const old = await signIn(A, desk.email);
      await bothLinks(A, desk);
      const moved = `corrected${seq}.${stamp}@example.test`;
      const res = await put(sa.token, `/staff/${desk.id}`, { email: moved });
      expect(res.status).toBe(200);
      expect((await get(old.access, '/auth/me')).status).toBe(401);
      expect((await refresh(old.refresh)).status).toBe(401);
      expect(await unused(desk.id)).toBe(0);
      expect(outbox.map((m) => m.to)).toEqual([desk.email]);
      expect(outbox[0]!.text + outbox[0]!.html).not.toContain(moved);
      expect((await signIn(A, moved)).access).toBeTruthy();
    });

    it('nothing of that when only the phone or the name changes', async () => {
      const sa = await person(A, 'superAdmin');
      const desk = await person(A);
      const old = await signIn(A, desk.email);
      await bothLinks(A, desk);
      const res = await put(sa.token, `/staff/${desk.id}`, {
        name: 'Same Person',
        email: desk.email.toUpperCase(),
        phone: '9000000001',
      });
      expect(res.status).toBe(200);
      expect((await get(old.access, '/auth/me')).status).toBe(200);
      expect(await unused(desk.id)).toBe(2);
      expect(outbox).toEqual([]);
    });
  });

  describe('changing your own email in My profile', () => {
    const wanted = () => `own${(seq += 1)}.${stamp}@example.test`;
    const failures = (userId: string) =>
      owner.auditLog.findMany({
        where: { actorUserId: userId, result: 'FAILURE' },
        orderBy: { createdAt: 'asc' },
      });

    it('asks for the current password: nothing is sent without it, and the person stays signed in', async () => {
      const who = await person(A);
      for (const currentPassword of [undefined, '', 'Wrong-password-1']) {
        await redis.clearPrefixKeys();
        const res = await post(who.token, '/account/email/request', {
          email: wanted(),
          currentPassword,
        });
        expect({ status: res.status, field: res.body.field, reason: res.body.reason }).toEqual({
          status: 400,
          field: 'currentPassword',
          reason: currentPassword ? 'WRONG_PASSWORD' : 'REQUIRED',
        });
      }
      expect(outbox).toEqual([]);
      expect((await get(who.token, '/account/me')).status).toBe(200);
      const lines = await failures(who.id);
      expect(lines).toHaveLength(3);
      expect(lines.at(-1)!.metadata).toMatchObject({ reason: 'WRONG_PASSWORD' });
      expect(JSON.stringify(lines)).not.toContain('Wrong-password-1');
    });

    it('wrong tries lock it, with the same count as change password', async () => {
      const who = await person(A);
      const { access } = await signIn(A, who.email);
      const change = () =>
        post(access, '/auth/change-password', {
          currentPassword: PASSWORD,
          newPassword: NEW_PASSWORD,
        });
      const locked = () =>
        owner.auditLog.count({ where: { actorUserId: who.id, action: 'AUTH_LOCKOUT' } });
      for (let tries = 0; tries < 30 && (await locked()) === 0; tries += 1) {
        await post(access, '/account/email/request', {
          email: wanted(),
          currentPassword: 'Wrong-password-1',
        });
      }
      expect(await locked()).toBe(1);
      // the right one is refused now, here and at change password
      const res = await post(access, '/account/email/request', {
        email: wanted(),
        currentPassword: PASSWORD,
      });
      expect([res.status, res.body.reason]).toEqual([400, 'WRONG_PASSWORD']);
      expect(outbox).toEqual([]);
      expect((await change()).status).toBe(401);
    });

    /** Asks for the code and types it; `refreshToken` is what the web server adds. */
    async function changeEmail(access: string, refreshToken?: string) {
      const email = wanted();
      const asked = await post(access, '/account/email/request', {
        email,
        currentPassword: PASSWORD,
      });
      expect(asked.status).toBe(200);
      const res = await post(access, '/account/email/confirm', { code: code(), refreshToken });
      expect(res.status).toBe(200);
      return email;
    }

    it('keeps the session that made it, ends the others, cancels links and tells the old address', async () => {
      const who = await person(A);
      const here = await signIn(A, who.email);
      const there = await signIn(A, who.email);
      await bothLinks(A, who);
      outbox.length = 0;
      const email = await changeEmail(here.access, here.refresh);
      expect(await unused(who.id)).toBe(0);
      expect(await liveSessions(who.id)).toBe(1);
      expect((await refresh(there.refresh)).status).toBe(401);
      expect((await refresh(here.refresh)).status).toBe(200);
      expect((await get(here.access, '/account/me')).body.email).toBe(email);
      // the code went to the new address, the notice to the old one, and it does not name the new one
      expect(outbox.map((m) => m.to)).toEqual([email, who.email]);
      expect(outbox[1]!.text + outbox[1]!.html).not.toContain(email);
    });

    it('a refresh token of an earlier turn of the same session still keeps it', async () => {
      const who = await person(A);
      const here = await signIn(A, who.email);
      const next = (await refresh(here.refresh)).body;
      await changeEmail(here.access, here.refresh);
      expect((await refresh(next.refreshToken)).status).toBe(200);
    });

    it('ends every session without one, or with one that is not this person own', async () => {
      const other = await person(A);
      const theirs = await signIn(A, other.email);
      for (const refreshToken of [undefined, 'junk', theirs.refresh, `h.${A.tenant}.nope.secret`]) {
        await redis.clearPrefixKeys();
        const who = await person(A);
        const here = await signIn(A, who.email);
        await changeEmail(here.access, refreshToken);
        expect(await liveSessions(who.id)).toBe(0);
      }
      expect((await refresh(theirs.refresh)).status).toBe(200);
    });

    it('ends the session too when its id comes with a wrong secret', async () => {
      const who = await person(A);
      const here = await signIn(A, who.email);
      await changeEmail(here.access, here.refresh.replace(/[^.]+$/, 'wrongsecret'));
      expect(await liveSessions(who.id)).toBe(0);
    });

    it('a code asked before a new password or a promotion is dead', async () => {
      const who = await person(A);
      const email = wanted();
      await post(who.token, '/account/email/request', { email, currentPassword: PASSWORD });
      const typed = code();
      // what a promotion or a new password does to the number; then the person signs in again
      await owner.user.update({ where: { id: who.id }, data: { tokenVersion: { increment: 1 } } });
      const { access } = await signIn(A, who.email);
      const res = await post(access, '/account/email/confirm', { code: typed });
      expect([res.status, res.body.code, res.body.reason]).toEqual([400, 'OTP_INVALID', 'EXPIRED']);
      expect((await stored(who.id)).email).toBe(who.email);
    });
  });

  describe('a password code sent to the old address', () => {
    async function askPasswordCode(who: Person): Promise<string> {
      expect(
        (await post(who.token, '/account/password/request', { email: who.email })).status,
      ).toBe(200);
      return code();
    }
    const confirm = (who: Person, typed: string) =>
      post(who.token, '/account/password/confirm', { code: typed, newPassword: NEW_PASSWORD });

    it('is dead after the person changes their own email', async () => {
      const who = await person(A);
      const passwordCode = await askPasswordCode(who);
      await post(who.token, '/account/email/request', {
        email: `away${(seq += 1)}.${stamp}@example.test`,
        currentPassword: PASSWORD,
      });
      expect((await post(who.token, '/account/email/confirm', { code: code() })).status).toBe(200);
      // the access token made before the change still works: only the code is dead
      const res = await confirm(who, passwordCode);
      expect([res.status, res.body.code, res.body.reason]).toEqual([400, 'OTP_INVALID', 'EXPIRED']);
      expect(await stored(who.id)).toMatchObject({ passwordHash, tokenVersion: 0 });
    });

    it('saves nothing when the address changes after the code was checked', async () => {
      const who = await person(A);
      const passwordCode = await askPasswordCode(who);
      const real = passwords.hash.bind(passwords);
      const spy = jest.spyOn(passwords, 'hash').mockImplementationOnce(async (plain) => {
        await owner.user.update({
          where: { id: who.id },
          data: { email: `meanwhile${(seq += 1)}.${stamp}@example.test` },
        });
        return real(plain);
      });
      try {
        expect((await confirm(who, passwordCode)).status).toBe(401);
      } finally {
        spy.mockRestore();
      }
      expect(await stored(who.id)).toMatchObject({ passwordHash, tokenVersion: 0 });
    });
  });

  describe('a link used while the Staff screen changes the same person', () => {
    it.each<[string, (sa: Person, who: Person) => PromiseLike<Loose>]>([
      ['switched off', (sa, who) => post(sa.token, `/staff/${who.id}/deactivate`)],
      [
        'given another address',
        (sa, who) =>
          put(sa.token, `/staff/${who.id}`, { email: `fixed${(seq += 1)}.${stamp}@example.test` }),
      ],
    ])('both finish when the person is %s', async (_what, change) => {
      const sa = await person(A, 'superAdmin');
      const who = await person(A);
      const token = await link(A, who, 'PASSWORD_RESET');
      let reached!: () => void;
      let release!: () => void;
      const holding = new Promise<void>((done) => (reached = done));
      const gate = new Promise<void>((done) => (release = done));
      const real = passwords.hashTrusted.bind(passwords);
      // the link is taken and the person's row not yet saved
      const spy = jest.spyOn(passwords, 'hashTrusted').mockImplementationOnce(async (plain) => {
        reached();
        await gate;
        return real(plain);
      });
      try {
        const used = Promise.resolve(useLink('reset-password', token));
        await holding;
        const staffWrite = Promise.resolve(change(sa, who));
        try {
          await someoneWaits();
        } finally {
          release();
        }
        expect([(await used).status, (await staffWrite).status]).toEqual([204, 200]);
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('a link that no longer works', () => {
    const lines = (userId: string) =>
      owner.auditLog.findMany({ where: { entityId: userId, action: 'AUTH_LINK_REFUSED' } });

    it('is logged for the known account, with the same answer as any bad link', async () => {
      const who = await person(A);
      const token = await link(A, who, 'PASSWORD_RESET');
      await owner.authActionToken.updateMany({
        where: { userId: who.id },
        data: { usedAt: new Date() },
      });
      const res = await useLink('reset-password', token);
      const junk = await useLink('reset-password', 'junk');
      expect([res.status, res.body.message]).toEqual([400, junk.body.message]);
      expect(await lines(who.id)).toEqual([
        expect.objectContaining({
          tenantId: A.tenant,
          actorUserId: null,
          result: 'FAILURE',
          statusCode: 400,
          entityLabel: who.code,
        }),
      ]);
      const text = JSON.stringify(await lines(who.id));
      expect(text).not.toContain(who.email);
      expect(text).not.toContain(token.split('.')[3]);
    });

    it('also when it has expired or the person is switched off', async () => {
      const expired = await person(A);
      const token = await link(A, expired, 'PASSWORD_RESET');
      await owner.authActionToken.updateMany({
        where: { userId: expired.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect((await useLink('reset-password', token)).status).toBe(400);
      expect(await lines(expired.id)).toHaveLength(1);
      const off = await person(A);
      const offToken = await link(A, off, 'PASSWORD_RESET');
      await owner.user.update({ where: { id: off.id }, data: { isActive: false } });
      expect((await useLink('reset-password', offToken)).status).toBe(400);
      expect(await lines(off.id)).toHaveLength(1);
    });

    it('writes nothing for a wrong secret, or for a good link with a weak password', async () => {
      const who = await person(A);
      const token = await link(A, who, 'PASSWORD_RESET');
      const [h, tenant, id] = token.split('.');
      expect((await useLink('reset-password', `${h}.${tenant}.${id}.wrong`)).status).toBe(400);
      const weak = await http().post('/auth/reset-password').send({ token, newPassword: 'short' });
      expect(weak.status).toBe(400);
      expect(await lines(who.id)).toEqual([]);
    });
  });

  describe('Indigo people', () => {
    it('lose their unused reset links with a new password', async () => {
      const employee = await owner.hqUser.create({
        data: {
          email: `ls-emp-${stamp}@example.test`,
          displayName: 'Links Employee',
          passwordHash,
          mustChangePassword: false,
          indigoRole: 'EMPLOYEE',
        },
      });
      const open = () =>
        owner.hqAuthActionToken.count({ where: { hqUserId: employee.id, usedAt: null } });
      await actionTokens.createHqResetToken({ hqUserId: employee.id });
      expect(await open()).toBe(1);
      const res = await post(
        tokenService.signHqAccess({ userId: employee.id }),
        '/auth/change-password',
        { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      );
      expect(res.status).toBe(200);
      expect(await open()).toBe(0);
      await actionTokens.createHqResetToken({ hqUserId: employee.id });
      const reset = await post(
        tokenService.signHqAccess({ userId: hqAdmin }),
        `/indigo/employees/${employee.id}/reset-password`,
      );
      expect(reset.status).toBeLessThan(300);
      expect(await open()).toBe(0);
    });
  });
});
