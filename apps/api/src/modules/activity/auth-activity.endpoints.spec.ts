import 'reflect-metadata';
import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createOwnerPrisma } from '../../database/db-test.util';

loadEnv({ path: path.resolve(process.cwd(), '../../.env') });
loadEnv({ path: path.resolve(process.cwd(), '.env') });

function testUrl(envKey: string, owner = false): string {
  const raw = process.env[envKey];
  if (!raw) {
    throw new Error(`${envKey} is required for the activity tests`);
  }
  const u = new URL(raw);
  if (owner && u.pathname.replace(/^\//, '') !== 'hospigo_test') {
    throw new Error('Refusing a non-test owner database');
  }
  if (!owner) {
    u.pathname = '/hospigo_test';
  }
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

describe('sign-in events in the activity log (HTTP)', () => {
  jest.setTimeout(180_000);
  const owner = createOwnerPrisma();
  const stamp = Date.now();
  const password = 'Correct-Horse-9-battery';
  let app: INestApplication;
  let tenant = '';
  let accessCode = '';
  let email = '';
  let userId = '';
  let hqEmail = '';
  let hqId = '';

  beforeAll(async () => {
    const { AppModule } = await import('../../app.module');
    const { PasswordService } = await import('../auth/password.service');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    const hash = await app.get(PasswordService).hash(password);
    accessCode = `acta-${stamp}`;
    const hospital = await owner.hospital.create({
      data: {
        code: `ACTA_${stamp}`,
        name: 'Sign-in Activity Hospital',
        isTest: true,
        branches: { create: [{ code: 'MAIN', name: 'Main', isMain: true, accessCode }] },
      },
      include: { branches: true },
    });
    tenant = hospital.id;
    email = `acta_${stamp}@example.test`;
    const user = await owner.user.create({
      data: {
        tenantId: tenant,
        code: `ACTA${stamp}`.slice(0, 40),
        email,
        displayName: 'Meera Nair',
        passwordHash: hash,
        mustChangePassword: false,
      },
    });
    userId = user.id;
    await owner.userBranch.create({
      data: { tenantId: tenant, userId, branchId: hospital.branches[0]!.id },
    });
    hqEmail = `acta-hq-${stamp}@example.test`;
    const hq = await owner.hqUser.create({
      data: {
        email: hqEmail,
        displayName: 'Ravi Kulkarni',
        passwordHash: hash,
        indigoRole: 'EMPLOYEE',
        mustChangePassword: false,
      },
    });
    hqId = hq.id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const http = () => request(app.getHttpServer());
  const hospitalLines = () =>
    owner.auditLog.findMany({
      where: { tenantId: tenant, source: { in: ['AUTH', 'EXPLICIT'] }, entityType: 'auth' },
      orderBy: { createdAt: 'asc' },
    });

  it('a hospital sign-in, a wrong password, a sign-out and a refused refresh are all in the hospital log', async () => {
    const bad = await http()
      .post('/auth/hospital/login')
      .send({ accessCode, email, password: 'wrong-password-1' });
    expect(bad.status).toBe(401);
    const good = await http().post('/auth/hospital/login').send({ accessCode, email, password });
    expect(good.status).toBe(200);
    const { refreshToken } = good.body as { refreshToken: string };
    expect((await http().post('/auth/logout').send({ refreshToken })).status).toBe(200);
    // the ended session cannot be refreshed
    expect((await http().post('/auth/refresh').send({ refreshToken })).status).toBe(401);

    const rows = await hospitalLines();
    const seen = rows.map((r) => [r.action, r.result]);
    expect(seen).toEqual(
      expect.arrayContaining([
        ['AUTH_LOGIN_FAILED', 'FAILURE'],
        ['AUTH_LOGIN_SUCCESS', 'SUCCESS'],
        ['AUTH_LOGOUT', 'SUCCESS'],
        ['AUTH_REFRESH_FAILED', 'FAILURE'],
      ]),
    );
    const failed = rows.find((r) => r.action === 'AUTH_LOGIN_FAILED')!;
    expect(failed).toMatchObject({ actionType: 'LOGIN', module: 'AUTH', statusCode: 401 });
    const success = rows.find((r) => r.action === 'AUTH_LOGIN_SUCCESS')!;
    expect(success).toMatchObject({
      actorUserId: userId,
      actorName: 'Meera Nair',
      actionType: 'LOGIN',
    });
    const out = rows.find((r) => r.action === 'AUTH_LOGOUT')!;
    expect(out).toMatchObject({
      actorUserId: userId,
      actorName: 'Meera Nair',
      actionType: 'LOGOUT',
    });
    // never the typed email or password
    expect(JSON.stringify(rows)).not.toContain(password);
    expect(JSON.stringify(rows)).not.toContain('wrong-password-1');
  });

  it('a sign-in with an unknown access code goes to HQ’s own log, with no hospital and no person', async () => {
    const before = await owner.hqActivityLog.count({
      where: { action: 'AUTH_LOGIN_FAILED_UNKNOWN_HOSPITAL' },
    });
    const res = await http()
      .post('/auth/hospital/login')
      .send({
        accessCode: `nobody-${stamp}`,
        email: 'someone@example.test',
        password: 'x-y-z-123',
      });
    expect(res.status).toBe(401);
    const rows = await owner.hqActivityLog.findMany({
      where: { action: 'AUTH_LOGIN_FAILED_UNKNOWN_HOSPITAL' },
    });
    expect(rows.length).toBe(before + 1);
    expect(rows.at(-1)).toMatchObject({
      hqUserId: null,
      tenantId: null,
      result: 'FAILURE',
      source: 'AUTH',
      actionType: 'LOGIN',
    });
    expect(JSON.stringify(rows.at(-1))).not.toContain('someone@example.test');
  });

  it('HQ sign-in, a wrong HQ password and an HQ sign-out are in the HQ log, named', async () => {
    const bad = await http()
      .post('/auth/hq/login')
      .send({ email: hqEmail, password: 'wrong-password-1' });
    expect(bad.status).toBe(401);
    const good = await http().post('/auth/hq/login').send({ email: hqEmail, password });
    expect(good.status).toBe(200);
    expect(
      (await http().post('/auth/logout').send({ refreshToken: good.body.refreshToken })).status,
    ).toBe(200);
    const rows = await owner.hqActivityLog.findMany({
      where: { hqUserId: hqId },
      orderBy: { createdAt: 'asc' },
    });
    expect(rows.map((r) => [r.action, r.result])).toEqual([
      ['AUTH_LOGIN_FAILED', 'FAILURE'],
      ['AUTH_LOGIN_SUCCESS', 'SUCCESS'],
      ['AUTH_LOGOUT', 'SUCCESS'],
    ]);
    expect(rows.every((r) => r.actorName === 'Ravi Kulkarni' && r.actorRole === 'HQ_STAFF')).toBe(
      true,
    );
    // an unknown HQ email is a line with no person
    await http()
      .post('/auth/hq/login')
      .send({ email: `nobody-${stamp}@example.test`, password: 'x-y-z-123' });
    const unknown = await owner.hqActivityLog.findFirst({
      where: { hqUserId: null, action: 'AUTH_LOGIN_FAILED' },
    });
    expect(unknown).toMatchObject({ result: 'FAILURE', source: 'AUTH' });
    expect(JSON.stringify(unknown)).not.toContain('nobody-');
  });
});
