import 'reflect-metadata';
import 'dotenv/config';
import { readFileSync } from 'fs';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { RequestMethod, ValidationPipe, type INestApplication } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { DiscoveryModule, DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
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

import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import { AUDIT_READ_KEY, NOT_SENSITIVE_KEY } from './activity.decorators';

type Route = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  where: string;
  isPublic: boolean;
  declaresRead: boolean;
  kind: 'HOSPITAL' | 'HQ' | 'PATIENT';
};

const VERBS: Record<number, Route['method']> = {
  [RequestMethod.GET]: 'GET',
  [RequestMethod.POST]: 'POST',
  [RequestMethod.PUT]: 'PUT',
  [RequestMethod.PATCH]: 'PATCH',
  [RequestMethod.DELETE]: 'DELETE',
};

/**
 * Writes that need no signed-in person, with the reason each one is outside the request log. Every one of them
 * writes its OWN line where there is a person to name (see auth-activity.endpoints.spec.ts), or belongs to the
 * patient app, which has no hospital staff actor.
 */
const PUBLIC_WRITES = [
  'POST /auth/hospital/login',
  'POST /auth/hq/login',
  'POST /auth/refresh',
  'POST /auth/logout',
  'POST /auth/forgot-password',
  'POST /auth/hq/forgot-password',
  'POST /auth/reset-password',
  'POST /auth/activate',
  'POST /patient/auth/request-otp',
  'POST /patient/auth/verify-otp',
  'POST /patient/auth/refresh',
  'POST /patient/auth/logout',
];

describe('activity log coverage: every write is logged and every read declares itself (HTTP)', () => {
  jest.setTimeout(580_000);
  const owner = createOwnerPrisma();
  const stamp = Date.now();
  let app: INestApplication;
  const routes: Route[] = [];
  let tenant = '';
  let adminToken = '';
  let hqToken = '';
  let hqId = '';

  beforeAll(async () => {
    const { AppModule } = await import('../../app.module');
    const { TokenService } = await import('../auth/token.service');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, DiscoveryModule],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    // every route of every controller, from the real metadata
    const reflector = app.get(Reflector);
    const scanner = new MetadataScanner();
    for (const wrapper of app.get(DiscoveryService).getControllers()) {
      const type = wrapper.metatype;
      if (!type || !wrapper.instance) {
        continue;
      }
      const prefix = [Reflect.getMetadata(PATH_METADATA, type)].flat()[0] ?? '';
      const kinds =
        reflector.get<string[] | undefined>('auth:tokenKinds', type) ?? (['HOSPITAL'] as string[]);
      for (const name of scanner.getAllMethodNames(Object.getPrototypeOf(wrapper.instance))) {
        const handler = (wrapper.instance as Record<string, unknown>)[name] as (
          ...a: unknown[]
        ) => unknown;
        const verb = Reflect.getMetadata(METHOD_METADATA, handler);
        if (verb === undefined || !(verb in VERBS)) {
          continue;
        }
        const sub = [Reflect.getMetadata(PATH_METADATA, handler)].flat()[0] ?? '';
        const path = `/${[prefix, sub].filter((p) => p && p !== '/').join('/')}`.replace(
          /\/+/g,
          '/',
        );
        const targets = [handler, type];
        routes.push({
          method: VERBS[verb]!,
          path,
          where: `${type.name}.${name}`,
          isPublic: Boolean(reflector.getAllAndOverride(IS_PUBLIC_KEY, targets)),
          declaresRead:
            Boolean(reflector.getAllAndOverride(AUDIT_READ_KEY, targets)) ||
            Boolean(reflector.getAllAndOverride(NOT_SENSITIVE_KEY, targets)),
          kind: kinds.includes('HQ') ? 'HQ' : kinds.includes('PATIENT') ? 'PATIENT' : 'HOSPITAL',
        });
      }
    }

    const tokens = app.get(TokenService);
    const hospital = await owner.hospital.create({
      data: {
        code: `ACTC_${stamp}`,
        name: 'Coverage Hospital',
        isTest: true,
        branches: {
          create: [{ code: 'MAIN', name: 'Main', isMain: true, accessCode: `actc-${stamp}` }],
        },
      },
      include: { branches: true },
    });
    tenant = hospital.id;
    const branchId = hospital.branches[0]!.id;
    // every module on, so the sweep reaches the handlers and not only the module guard
    for (const code of ['OPD', 'IPD', 'PHARMACY', 'RADIOLOGY']) {
      const mod = await owner.module.upsert({
        where: { code },
        create: { code, name: code },
        update: { isActive: true },
      });
      await owner.hospitalModuleSubscription.create({
        data: { tenantId: tenant, moduleId: mod.id },
      });
      await owner.branchModule.create({
        data: { tenantId: tenant, branchId, moduleId: mod.id, enabledByIndigo: true },
      });
    }
    const { ensureSystemRolesForTenant } = await import('../../../prisma/seeds/reference');
    const roles = await ensureSystemRolesForTenant(owner, tenant);
    const user = await owner.user.create({
      data: {
        tenantId: tenant,
        code: `ACTC${stamp}`.slice(0, 40),
        email: `actc_${stamp}@example.test`,
        displayName: 'Meera Nair',
        passwordHash: 'x',
      },
    });
    await owner.userBranch.create({ data: { tenantId: tenant, userId: user.id, branchId } });
    await owner.roleAssignment.create({
      data: {
        tenantId: tenant,
        userId: user.id,
        roleId: roles.superAdminRoleId,
        scopeType: 'HOSPITAL',
      },
    });
    adminToken = tokens.signHospitalAccess({ tenantId: tenant, userId: user.id, branchId });
    const hq = await owner.hqUser.create({
      data: {
        email: `actc-hq-${stamp}@example.test`,
        displayName: 'Ravi Kulkarni',
        passwordHash: 'x',
        indigoRole: 'OWNER',
        mustChangePassword: false,
      },
    });
    hqId = hq.id;
    hqToken = tokens.signHqAccess({ userId: hq.id });
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  it('finds the routes (a sanity check of this test)', () => {
    expect(routes.length).toBeGreaterThan(300);
    expect(routes.filter((r) => r.method !== 'GET').length).toBeGreaterThan(150);
  });

  it('every GET declares itself: @AuditRead (sensitive) or @NotSensitive; a new read cannot be forgotten', () => {
    const missing = routes
      .filter((r) => r.method === 'GET' && !r.isPublic && !r.declaresRead)
      .map((r) => `${r.where} ${r.path}`);
    expect(missing).toEqual([]);
  });

  it('the writes that need no signed-in person are exactly the known list', () => {
    const open = routes
      .filter((r) => r.method !== 'GET' && r.isPublic)
      .map((r) => `${r.method} ${r.path}`)
      .sort();
    expect(open).toEqual([...PUBLIC_WRITES].sort());
  });

  it('every write the log can show by its route has a sentence on the web', () => {
    const words = readFileSync(
      path.resolve(__dirname, '../../../../web/src/config/staff-copy/activity-routes.ts'),
      'utf8',
    );
    const unworded = routes
      .filter((r) => r.method !== 'GET' && !r.isPublic && r.kind !== 'PATIENT')
      .map((r) => `${r.method} ${r.path}`)
      .filter((route) => !words.includes(`'${route}':`));
    expect(unworded).toEqual([]);
  });

  it('every other write, called with an empty body and made-up ids, leaves a line in the log (a success, a failure or a refusal)', async () => {
    const writes = routes.filter((r) => r.method !== 'GET' && !r.isPublic && r.kind !== 'PATIENT');
    const silent: string[] = [];
    for (const r of writes) {
      const url = r.path.replace(/:[A-Za-z]+/g, 'x0123456789');
      const hqRoute = r.kind === 'HQ';
      const count = () =>
        hqRoute
          ? owner.hqActivityLog.count({ where: { hqUserId: hqId } })
          : owner.auditLog.count({ where: { tenantId: tenant } });
      const before = await count();
      const call = request(app.getHttpServer())[r.method.toLowerCase() as 'post'](url);
      await call
        .set({ Authorization: `Bearer ${hqRoute ? hqToken : adminToken}` })
        .send({})
        .then(
          () => undefined,
          () => undefined,
        );
      if ((await count()) <= before) {
        silent.push(`${r.method} ${r.path} (${r.where})`);
      }
    }
    expect(silent).toEqual([]);
  });

  it('opening a patient record names the patient by the UHID only (never the name); other openings get the code from the central log', async () => {
    const branch = await owner.branch.findFirstOrThrow({ where: { tenantId: tenant } });
    const someone = await owner.user.findFirstOrThrow({ where: { tenantId: tenant } });
    const patient = await owner.patient.create({
      data: {
        createdBy: someone.id,
        tenantId: tenant,
        uhid: '2627/00418',
        registeredBranchId: branch.id,
        name: 'Asha Rao',
      },
    });
    const get = (url: string) =>
      request(app.getHttpServer())
        .get(url)
        .set({ Authorization: `Bearer ${adminToken}` });
    expect((await get(`/patients/${patient.id}`)).status).toBe(200);
    expect((await get(`/patients/${patient.id}/overview`)).status).toBe(200);
    const lines = await owner.auditLog.findMany({
      where: { tenantId: tenant, entityId: patient.id },
      orderBy: { createdAt: 'asc' },
    });
    const record = lines.find((l) => l.action === 'PATIENT_VIEW');
    const overview = lines.find((l) => l.action === 'PATIENT_OVERVIEW_VIEW');
    expect(record).toMatchObject({
      entityLabel: '2627/00418',
      actorName: 'Meera Nair',
      module: 'PATIENTS',
    });
    expect(overview).toMatchObject({
      source: 'READ',
      actionType: 'VIEW',
      entityType: 'PATIENT',
      entityLabel: '2627/00418',
      actorName: 'Meera Nair',
      result: 'SUCCESS',
      module: 'PATIENTS',
    });
    // one line per opening, and never the name
    expect(lines.filter((l) => l.action === 'PATIENT_VIEW')).toHaveLength(1);
    expect(JSON.stringify(lines)).not.toContain('Asha');
  });
});
