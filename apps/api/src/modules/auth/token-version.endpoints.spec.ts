/**
 * docs/security/old-token-after-promotion-plan.md: what was made before a promotion or a new password
 * stops working at once, also when the other write was already running.
 */
import 'reflect-metadata';
import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import jwt from 'jsonwebtoken';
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
    throw new Error(`${envKey} is required for the sign-in tests`);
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

const HOSPITAL_SECRET =
  process.env.JWT_HOSPITAL_ACCESS_SECRET || 'test-hospital-access-secret-min-32-chars!!';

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
  JWT_HOSPITAL_ACCESS_SECRET: HOSPITAL_SECRET,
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
  east: string;
  accessCode: string;
  superAdmin: string;
  admin: string;
  desk: string;
};
type Person = { id: string; email: string; token: string };
type Signed = { access: string; refresh: string };

const PASSWORD = 'Zq7!verylongpassword';
const NEW_PASSWORD = 'Vm4!anothergoodpassword';

describe('old tokens and sessions after a promotion or a new password (HTTP)', () => {
  jest.setTimeout(300_000);
  const owner = createOwnerPrisma();
  const outbox: MailMessage[] = [];
  let app: INestApplication;
  let tokenService: TokenService;
  let actionTokens: ActionTokenService;
  let passwords: PasswordService;
  let redis: AuthRedisService;
  let passwordHash = '';
  const stamp = Date.now();
  let seq = 0;
  let A: Hospital;
  let B: Hospital;

  async function seedHospital(label: string): Promise<Hospital> {
    const branch = (code: string, isMain: boolean) => ({
      code,
      name: `${code} Branch`,
      isMain,
      accessCode: `tv-${label}-${code}-${stamp}`.toLowerCase(),
    });
    const hospital = await owner.hospital.create({
      data: {
        code: `TV_${label}_${stamp}`,
        name: `Version ${label}`,
        isTest: true,
        branches: { create: [branch('MAIN', true), branch('EAST', false)] },
      },
      include: { branches: true },
    });
    const system = await ensureSystemRolesForTenant(owner, hospital.id);
    const desk = await owner.role.create({
      data: { tenantId: hospital.id, code: 'CUSTOM_DESK', name: `Desk ${label}` },
    });
    const main = hospital.branches.find((b) => b.isMain)!;
    return {
      tenant: hospital.id,
      main: main.id,
      east: hospital.branches.find((b) => !b.isMain)!.id,
      accessCode: main.accessCode,
      superAdmin: system.superAdminRoleId,
      admin: system.branchAdminRoleId,
      desk: desk.id,
    };
  }

  async function person(h: Hospital, role: 'superAdmin' | 'admin' | 'desk'): Promise<Person> {
    seq += 1;
    const user = await owner.user.create({
      data: {
        tenantId: h.tenant,
        code: `V${seq}-${stamp}`,
        email: `tv${seq}.${stamp}@example.test`,
        displayName: `Person Number${seq}`,
        passwordHash,
        mustChangePassword: false,
        passwordChangedAt: new Date(),
      },
    });
    await owner.userBranch.createMany({
      data: [h.main, h.east].map((branchId) => ({ tenantId: h.tenant, userId: user.id, branchId })),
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
    redis.setKeyPrefix(`tv-test-${stamp}:`);
    passwordHash = await passwords.hash(PASSWORD);
    A = await seedHospital('A');
    B = await seedHospital('B');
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

  async function signIn(h: Hospital, who: Person, password = PASSWORD): Promise<Signed> {
    const res = await login(h, who.email, password);
    expect(res.status).toBe(200);
    return { access: res.body.accessToken, refresh: res.body.refreshToken };
  }

  /** Every door a signed-in token opens, read and write, with a permission and without one. */
  async function statuses(token: string): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const url of ['/auth/me', '/account/me', '/dashboard/summary', '/staff', '/roles']) {
      out[url] = (await get(token, url)).status;
    }
    return out;
  }
  const allRefused = {
    '/auth/me': 401,
    '/account/me': 401,
    '/dashboard/summary': 401,
    '/staff': 401,
    '/roles': 401,
  };

  const version = async (userId: string): Promise<number> =>
    (await owner.user.findUniqueOrThrow({ where: { id: userId } })).tokenVersion;
  const bump = (userId: string) =>
    owner.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
  const storedUser = (userId: string) => owner.user.findUniqueOrThrow({ where: { id: userId } });

  async function promote(h: Hospital, by: Person, who: Person, email = who.email) {
    const res = await put(by.token, `/staff/${who.id}`, {
      branchIds: [h.main],
      roles: [{ roleId: h.superAdmin }],
      confirmEmail: email,
      askNewPassword: true,
    });
    expect(res.status).toBe(200);
  }

  async function activate(h: Hospital, who: Person) {
    const { rawToken } = await actionTokens.createHospitalToken({
      tenantId: h.tenant,
      userId: who.id,
      purpose: 'ACTIVATION',
      requestId: 'tv-test',
    });
    const res = await http()
      .post('/auth/activate')
      .send({ token: rawToken, newPassword: NEW_PASSWORD });
    expect(res.status).toBe(204);
  }

  /** The real mail job, run by hand, with a mailbox of its own. */
  function mailProcessor(sent: MailMessage[]) {
    const processor = new MailProcessor(
      actionTokens,
      app.get(TenantDb),
      app.get(HqPrismaService),
      { send: async (m: MailMessage) => void sent.push(m) },
      app.get(ConfigService),
    );
    return (data: { kind: string; tenantId: string; userId: string }) =>
      (processor as Loose).process({ data }) as Promise<void>;
  }

  describe('a promotion', () => {
    it('ends the old access token and session, before and after the person activates', async () => {
      const sa = await person(A, 'superAdmin');
      const desk = await person(A, 'desk');
      const old = await signIn(A, desk);
      expect((await get(old.access, '/auth/me')).status).toBe(200);

      await promote(A, sa, desk);
      expect(await statuses(old.access)).toEqual(allRefused);
      expect((await refresh(old.refresh)).status).toBe(401);

      // the real owner sets a password: the old token must not come back to life
      await activate(A, desk);
      expect(await statuses(old.access)).toEqual(allRefused);
      expect((await refresh(old.refresh)).status).toBe(401);
      const switched = await post(old.access, '/auth/switch-branch', {
        branchId: A.east,
        refreshToken: old.refresh,
      });
      expect(switched.status).toBe(401);

      const fresh = await signIn(A, desk, NEW_PASSWORD);
      expect((await get(fresh.access, '/staff')).status).toBe(200);
      expect((await get(fresh.access, '/roles')).status).toBe(200);
      expect((await refresh(fresh.refresh)).status).toBe(200);
    });

    it('without a new password still ends what was signed in; the same password signs in', async () => {
      const sa = await person(A, 'superAdmin');
      const desk = await person(A, 'desk');
      const old = await signIn(A, desk);
      const res = await put(sa.token, `/staff/${desk.id}`, {
        branchIds: [A.main],
        roles: [{ roleId: A.superAdmin }],
        confirmEmail: desk.email,
      });
      expect(res.status).toBe(200);
      expect(await statuses(old.access)).toEqual(allRefused);
      expect((await refresh(old.refresh)).status).toBe(401);
      const fresh = await signIn(A, desk);
      expect((await get(fresh.access, '/staff')).status).toBe(200);
    });

    it('leaves other people and the other hospital as they were', async () => {
      const sa = await person(A, 'superAdmin');
      const desk = await person(A, 'desk');
      const colleague = await person(A, 'desk');
      const stranger = await person(B, 'desk');
      const mine = await signIn(A, colleague);
      const theirs = await signIn(B, stranger);
      await promote(A, sa, desk);
      for (const s of [mine, theirs]) {
        expect((await get(s.access, '/auth/me')).status).toBe(200);
        expect((await refresh(s.refresh)).status).toBe(200);
      }
      expect(await version(colleague.id)).toBe(0);
      expect(await version(stranger.id)).toBe(0);
    });

    it('a token without a number works for an account that never changed, and only for that', async () => {
      const desk = await person(A, 'desk');
      const sign = (extra: Record<string, unknown>) =>
        jwt.sign(
          {
            tokenType: 'HOSPITAL',
            tenantId: A.tenant,
            userId: desk.id,
            branchId: A.main,
            sub: desk.id,
            ...extra,
          },
          HOSPITAL_SECRET,
          { algorithm: 'HS256', expiresIn: 600 },
        );
      const before = sign({});
      expect((await get(before, '/auth/me')).status).toBe(200);
      for (const ver of ['0', -1, 0.5, null]) {
        expect((await get(sign({ ver }), '/auth/me')).status).toBe(401);
      }
      await bump(desk.id);
      expect((await get(before, '/auth/me')).status).toBe(401);
      expect((await get(sign({ ver: 1 }), '/auth/me')).status).toBe(200);
      // a number that is ahead of the account is not accepted either
      expect((await get(sign({ ver: 2 }), '/auth/me')).status).toBe(401);
    });
  });

  describe('every new password', () => {
    async function ends(h: Hospital, who: Person, old: Signed, password: string) {
      expect(await statuses(old.access)).toEqual(allRefused);
      expect((await refresh(old.refresh)).status).toBe(401);
      const fresh = await signIn(h, who, password);
      expect((await get(fresh.access, '/auth/me')).status).toBe(200);
      expect((await refresh(fresh.refresh)).status).toBe(200);
    }

    it('by a reset link', async () => {
      const desk = await person(A, 'desk');
      const old = await signIn(A, desk);
      const { rawToken } = await actionTokens.createHospitalToken({
        tenantId: A.tenant,
        userId: desk.id,
        purpose: 'PASSWORD_RESET',
        requestId: 'tv-test',
      });
      const res = await http()
        .post('/auth/reset-password')
        .send({ token: rawToken, newPassword: NEW_PASSWORD });
      expect(res.status).toBe(204);
      await ends(A, desk, old, NEW_PASSWORD);
    });

    it('by the change-password route, which hands back working tokens', async () => {
      const desk = await person(A, 'desk');
      const old = await signIn(A, desk);
      const res = await post(old.access, '/auth/change-password', {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      });
      expect(res.status).toBe(200);
      expect((await get(res.body.accessToken, '/auth/me')).status).toBe(200);
      expect((await refresh(res.body.refreshToken)).status).toBe(200);
      await ends(A, desk, old, NEW_PASSWORD);
    });

    it('by My profile', async () => {
      const desk = await person(A, 'desk');
      const old = await signIn(A, desk);
      expect(
        (await post(old.access, '/account/password/request', { email: desk.email })).status,
      ).toBe(200);
      const code = /\b(\d{4,10})\b/.exec(outbox.at(-1)!.subject)![1]!;
      const res = await post(old.access, '/account/password/confirm', {
        code,
        newPassword: NEW_PASSWORD,
      });
      expect(res.status).toBe(200);
      await ends(A, desk, old, NEW_PASSWORD);
    });

    it('by the Indigo reset of a Super Admin', async () => {
      const sa = await person(A, 'superAdmin');
      const old = await signIn(A, sa);
      const oneTime = await passwords.hash(NEW_PASSWORD);
      const hq = app.get(HqPrismaService);
      const done = await hq.$queryRaw<Array<{ ok: boolean }>>`
        SELECT hq_reset_superadmin(${A.tenant}, ${sa.id}, ${oneTime}) AS ok`;
      expect(done[0]!.ok).toBe(true);
      expect(await statuses(old.access)).toEqual(allRefused);
      expect((await refresh(old.refresh)).status).toBe(401);
      // the one-time password still works, and leads to a change of password
      const res = await login(A, sa.email, NEW_PASSWORD);
      expect(res.body.mustChangePassword).toBe(true);
      const changed = await post(res.body.accessToken, '/auth/change-password', {
        currentPassword: NEW_PASSWORD,
        newPassword: PASSWORD,
      });
      expect(changed.status).toBe(200);
      expect((await get(changed.body.accessToken, '/staff')).status).toBe(200);
      // the token of the forced change is spent too
      expect(
        (
          await post(res.body.accessToken, '/auth/change-password', {
            currentPassword: PASSWORD,
            newPassword: NEW_PASSWORD,
          })
        ).status,
      ).toBe(401);
    });
  });

  describe('a session made with an older number', () => {
    it('is refused by refresh, and the whole family ends', async () => {
      const desk = await person(A, 'desk');
      const old = await signIn(A, desk);
      await bump(desk.id);
      expect((await refresh(old.refresh)).status).toBe(401);
      expect(await owner.authSession.count({ where: { userId: desk.id, revokedAt: null } })).toBe(
        0,
      );
    });

    it('is refused by branch switch, even with a current access token', async () => {
      const sa = await person(A, 'superAdmin');
      const old = await signIn(A, sa);
      await bump(sa.id);
      const current = tokenService.signHospitalAccess({
        tenantId: A.tenant,
        userId: sa.id,
        branchId: A.main,
        tokenVersion: 1,
      });
      const res = await post(current, '/auth/switch-branch', {
        branchId: A.east,
        refreshToken: old.refresh,
      });
      expect(res.status).toBe(401);
      expect(await owner.authSession.count({ where: { userId: sa.id, revokedAt: null } })).toBe(0);
    });
  });

  describe('an account that has had a new number', () => {
    it('keeps working through refresh and branch switch', async () => {
      const sa = await person(A, 'superAdmin');
      await bump(sa.id);
      await bump(sa.id);
      let s = await signIn(A, sa);
      for (const step of ['refresh', 'refresh again']) {
        const res = await refresh(s.refresh);
        expect({ step, status: res.status }).toEqual({ step, status: 200 });
        s = { access: res.body.accessToken, refresh: res.body.refreshToken };
        expect((await get(s.access, '/auth/me')).status).toBe(200);
      }
      const switched = await post(s.access, '/auth/switch-branch', {
        branchId: A.east,
        refreshToken: s.refresh,
      });
      expect(switched.status).toBe(200);
      expect((await get(switched.body.accessToken, '/auth/me')).status).toBe(200);
      const after = await refresh(switched.body.refreshToken);
      expect(after.status).toBe(200);
      expect((await get(after.body.accessToken, '/staff')).status).toBe(200);
    });

    it('branch switch refuses an old access token even with a current session', async () => {
      const { BranchSwitchService } = await import('./branch-switch.service');
      const sa = await person(A, 'superAdmin');
      await bump(sa.id);
      const current = await signIn(A, sa);
      // past the guard: the service itself must compare the number
      await expect(
        app.get(BranchSwitchService).switchBranch(
          {
            tokenType: 'HOSPITAL',
            tenantId: A.tenant,
            userId: sa.id,
            branchId: A.main,
            tokenVersion: 0,
          },
          { branchId: A.east, refreshToken: current.refresh },
          { ip: '127.0.0.1', userAgent: 'test' },
        ),
      ).rejects.toMatchObject({ status: 401 });
      expect((await refresh(current.refresh)).status).toBe(200);
    });

    it('/auth/me refuses when the number moves after the guard has let the request in', async () => {
      const { AuthService } = await import('./auth.service');
      const service = app.get(AuthService);
      const desk = await person(A, 'desk');
      const real = service.me.bind(service);
      const spy = jest.spyOn(service, 'me').mockImplementation(async (claims) => {
        await bump(desk.id);
        return real(claims);
      });
      try {
        expect((await get(desk.token, '/auth/me')).status).toBe(401);
        expect(spy).toHaveBeenCalledTimes(1);
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('while a promotion is still saving', () => {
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
     * Does what a promotion does to the person, starts `other` before committing, commits once `other`
     * is waiting for the person's row, and returns what `other` answered.
     */
    async function duringPromotion<T>(
      userId: string,
      other: () => PromiseLike<T>,
      alsoWrite: Record<string, unknown> = {},
    ): Promise<{ answer: T; hash: string }> {
      const hash = `promoted-${stamp}-${(seq += 1)}`;
      let pending: Promise<T> | undefined;
      await owner.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
          await tx.user.update({
            where: { id: userId },
            data: {
              passwordHash: hash,
              mustChangePassword: true,
              passwordChangedAt: null,
              tokenVersion: { increment: 1 },
              ...alsoWrite,
            },
          });
          await tx.authActionToken.updateMany({
            where: { userId, usedAt: null },
            data: { usedAt: new Date() },
          });
          await tx.authSession.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          pending = Promise.resolve(other());
          await someoneWaits();
        },
        { timeout: 30_000 },
      );
      return { answer: await pending!, hash };
    }

    it('a sign-in gets nothing that works', async () => {
      const desk = await person(A, 'desk');
      const { answer } = await duringPromotion<Loose>(desk.id, () => login(A, desk.email));
      // it may answer with tokens, made with the old number: they open nothing
      if (answer.status === 200) {
        expect(await statuses(answer.body.accessToken)).toEqual(allRefused);
        expect((await refresh(answer.body.refreshToken)).status).toBe(401);
      } else {
        expect(answer.status).toBe(401);
      }
    });

    // Refresh and switch are also stopped by the session being claimed once; the tests above that
    // only move the number prove the number checks.
    it('a refresh gets nothing that works', async () => {
      const desk = await person(A, 'desk');
      const old = await signIn(A, desk);
      const { answer } = await duringPromotion<Loose>(desk.id, () => refresh(old.refresh));
      expect(answer.status).toBe(401);
      expect(await owner.authSession.count({ where: { userId: desk.id, revokedAt: null } })).toBe(
        0,
      );
    });

    it('a branch switch gets nothing that works', async () => {
      const sa = await person(A, 'superAdmin');
      const old = await signIn(A, sa);
      const { answer } = await duringPromotion<Loose>(sa.id, () =>
        post(old.access, '/auth/switch-branch', { branchId: A.east, refreshToken: old.refresh }),
      );
      expect(answer.status).toBe(401);
      expect(await owner.authSession.count({ where: { userId: sa.id, revokedAt: null } })).toBe(0);
    });

    it('a change of password does not put a password back', async () => {
      const desk = await person(A, 'desk');
      const old = await signIn(A, desk);
      const { answer, hash } = await duringPromotion<Loose>(desk.id, () =>
        post(old.access, '/auth/change-password', {
          currentPassword: PASSWORD,
          newPassword: NEW_PASSWORD,
        }),
      );
      expect(answer.status).toBe(401);
      expect(await storedUser(desk.id)).toMatchObject({
        passwordHash: hash,
        mustChangePassword: true,
        passwordChangedAt: null,
        tokenVersion: 1,
      });
    });

    it('a My profile password change does not put a password back', async () => {
      const desk = await person(A, 'desk');
      await post(desk.token, '/account/password/request', { email: desk.email });
      const code = /\b(\d{4,10})\b/.exec(outbox.at(-1)!.subject)![1]!;
      const { answer, hash } = await duringPromotion<Loose>(desk.id, () =>
        post(desk.token, '/account/password/confirm', { code, newPassword: NEW_PASSWORD }),
      );
      expect(answer.status).toBe(401);
      expect(await storedUser(desk.id)).toMatchObject({ passwordHash: hash, tokenVersion: 1 });
    });

    it('a My profile email confirm does not move the address', async () => {
      const desk = await person(A, 'desk');
      const wanted = `moved.${stamp}@example.test`;
      await post(desk.token, '/account/email/request', {
        email: wanted,
        currentPassword: PASSWORD,
      });
      const code = /\b(\d{4,10})\b/.exec(outbox.at(-1)!.subject)![1]!;
      const { answer } = await duringPromotion<Loose>(desk.id, () =>
        post(desk.token, '/account/email/confirm', { code }),
      );
      expect(answer.status).toBe(401);
      expect((await storedUser(desk.id)).email).toBe(desk.email);
    });

    it('a mail job writes its link to the new address only', async () => {
      const desk = await person(A, 'desk');
      const moved = `after.${stamp}@example.test`;
      const sent: MailMessage[] = [];
      const processor = mailProcessor(sent);
      const job = () => processor({ kind: 'PASSWORD_RESET', tenantId: A.tenant, userId: desk.id });
      await duringPromotion(desk.id, job, { email: moved });
      expect(sent.map((m) => m.to)).toEqual([moved]);
    });

    it('a mail job does not wait for a password being saved, so the two cannot deadlock', async () => {
      const desk = await person(A, 'desk');
      const sent: MailMessage[] = [];
      const processor = mailProcessor(sent);
      await owner.$transaction(
        async (tx) => {
          await tx.user.update({ where: { id: desk.id }, data: { passwordHash: 'saving' } });
          await processor({ kind: 'PASSWORD_RESET', tenantId: A.tenant, userId: desk.id });
        },
        { timeout: 10_000 },
      );
      expect(sent.map((m) => m.to)).toEqual([desk.email]);
    });

    it('a staff write that was waiting is refused', async () => {
      const sa = await person(A, 'superAdmin');
      const desk = await person(A, 'desk');
      let pending: Promise<Loose> | undefined;
      await owner.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`staff|${A.tenant}`}, 0))`;
          await tx.user.update({ where: { id: sa.id }, data: { tokenVersion: { increment: 1 } } });
          pending = Promise.resolve(put(sa.token, `/staff/${desk.id}`, { name: 'Changed Name' }));
          await someoneWaits();
        },
        { timeout: 30_000 },
      );
      expect((await pending!).status).toBe(401);
      expect((await storedUser(desk.id)).displayName).not.toBe('Changed Name');
    });
  });

  describe('a forced change', () => {
    it('hands out nothing usable when a promotion lands between the save and the session', async () => {
      const { AuthService } = await import('./auth.service');
      const service = app.get(AuthService) as Loose;
      const desk = await person(A, 'desk');
      const old = await signIn(A, desk);
      const real = service.auditHospital.bind(service);
      const spy = jest
        .spyOn(service, 'auditHospital')
        .mockImplementation(async (...args: Loose[]) => {
          if (args[0] === 'AUTH_PASSWORD_CHANGE') await bump(desk.id);
          return real(...args);
        });
      try {
        const res = await post(old.access, '/auth/change-password', {
          currentPassword: PASSWORD,
          newPassword: NEW_PASSWORD,
        });
        expect(res.status).toBe(200);
        expect((await get(res.body.accessToken, '/auth/me')).status).toBe(401);
        expect((await refresh(res.body.refreshToken)).status).toBe(401);
      } finally {
        spy.mockRestore();
      }
    });
  });
});
