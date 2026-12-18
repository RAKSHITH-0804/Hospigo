import 'reflect-metadata';
import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  ValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createOwnerPrisma } from '../../database/db-test.util';
import { TenantDb } from '../../database/tenant-db';
import { AuthenticatedOnly, RequirePermission } from '../access/permission.decorators';
import { Public } from '../auth/public.decorator';
import { TokenKinds } from '../auth/token-kinds.decorator';
import { ActivityService } from './activity.service';
import { AuditRead, NotSensitive } from './activity.decorators';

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

/** Test-only routes: one of each kind the central log must handle. They live only in this test. */
@Controller('settings/probe')
@TokenKinds('HOSPITAL')
class HospitalProbeController {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly activity: ActivityService,
  ) {}

  @Post('ok')
  @HttpCode(200)
  @AuthenticatedOnly()
  ok(@Body() _body: unknown) {
    return { ok: true };
  }

  @Post('own-line')
  @HttpCode(200)
  @AuthenticatedOnly()
  async own() {
    await this.tenantDb.withTenant((tx) =>
      tx.auditLog.create({
        data: {
          tenantId: process.env.PROBE_TENANT!,
          action: 'PROBE_OWN_CHANGE',
          entityType: 'PROBE',
        },
      }),
    );
    return { ok: true };
  }

  @Post('boom')
  @AuthenticatedOnly()
  boom() {
    throw new BadRequestException('nope');
  }

  @Put('forbidden')
  @RequirePermission('audit.read')
  forbidden() {
    return { ok: true };
  }

  @Get('secret')
  @AuthenticatedOnly()
  @AuditRead('PROBE_VIEW', 'PROBE')
  secret() {
    this.activity.label('2627/00418');
    // a text that is not a code is ignored, never stored
    this.activity.label('Asha Rao has fever');
    return { ok: true };
  }

  @Get('plain')
  @AuthenticatedOnly()
  @NotSensitive()
  plain() {
    return { ok: true };
  }

  @Post('public-write')
  @HttpCode(200)
  @Public()
  publicWrite() {
    return { ok: true };
  }
}

@Controller('indigo/probe')
@TokenKinds('HQ')
class HqProbeController {
  @Post('ok')
  @HttpCode(200)
  @AuthenticatedOnly()
  ok() {
    return { ok: true };
  }
}

describe('the central activity log (HTTP)', () => {
  jest.setTimeout(180_000);
  const owner = createOwnerPrisma();
  const stamp = Date.now();
  let app: INestApplication;
  let tokens: import('../auth/token.service').TokenService;
  let tenant = '';
  let branch = '';
  let admin: { id: string; token: string };
  let plain: { id: string; token: string };
  let hq: { id: string; token: string };

  beforeAll(async () => {
    const { AppModule } = await import('../../app.module');
    const { TokenService } = await import('../auth/token.service');
    const hospital = await owner.hospital.create({
      data: {
        code: `ACTH_${stamp}`,
        name: 'Activity Http Hospital',
        isTest: true,
        branches: {
          create: [{ code: 'MAIN', name: 'Main', isMain: true, accessCode: `acth-${stamp}` }],
        },
      },
      include: { branches: true },
    });
    tenant = hospital.id;
    branch = hospital.branches[0]!.id;
    process.env.PROBE_TENANT = tenant;
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [HospitalProbeController, HqProbeController],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    tokens = app.get(TokenService);

    const { ensureSystemRolesForTenant } = await import('../../../prisma/seeds/reference');
    const roles = await ensureSystemRolesForTenant(owner, tenant);
    const person = async (key: string, roleId?: string) => {
      const u = await owner.user.create({
        data: {
          tenantId: tenant,
          code: `${key}${stamp}`.slice(0, 40),
          email: `acth_${key}_${stamp}@example.test`,
          displayName: key === 'admin' ? 'Meera Nair' : 'Kiran Shah',
          passwordHash: 'x',
        },
      });
      await owner.userBranch.create({ data: { tenantId: tenant, userId: u.id, branchId: branch } });
      if (roleId) {
        await owner.roleAssignment.create({
          data: { tenantId: tenant, userId: u.id, roleId, scopeType: 'HOSPITAL' },
        });
      }
      return {
        id: u.id,
        token: tokens.signHospitalAccess({ tenantId: tenant, userId: u.id, branchId: branch }),
      };
    };
    admin = await person('admin', roles.superAdminRoleId);
    plain = await person('plain');
    const h = await owner.hqUser.create({
      data: {
        email: `acth-hq-${stamp}@example.test`,
        displayName: 'Ravi Kulkarni',
        passwordHash: 'x',
        indigoRole: 'OWNER',
        mustChangePassword: false,
      },
    });
    hq = { id: h.id, token: tokens.signHqAccess({ userId: h.id }) };
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const lines = (where: Record<string, unknown> = {}) =>
    owner.auditLog.findMany({
      where: { tenantId: tenant, entityType: { not: 'auth' }, ...where },
      orderBy: { createdAt: 'asc' },
    });

  it('a write writes one AUTO line: who, role, module, action, result, no body', async () => {
    const before = (await lines()).length;
    const res = await http()
      .post('/settings/probe/ok')
      .set(auth(admin.token))
      .send({ note: 'Asha Rao has fever, amount 4500' });
    expect(res.status).toBe(200);
    const added = (await lines()).slice(before);
    expect(added).toHaveLength(1);
    const line = added[0]!;
    expect(line).toMatchObject({
      actorUserId: admin.id,
      actorName: 'Meera Nair',
      actorRole: 'SUPER_ADMIN',
      branchId: branch,
      module: 'SETTINGS',
      action: 'POST /settings/probe/ok',
      actionType: 'CREATE',
      result: 'SUCCESS',
      statusCode: 200,
      source: 'AUTO',
      entityLabel: null,
    });
    expect(line.requestId).toBeTruthy();
    // never the content of the request
    expect(JSON.stringify(line)).not.toMatch(/Asha|fever|4500/);
  });

  it('a feature that writes its own line is not logged twice; its line is stamped too', async () => {
    const before = (await lines()).length;
    expect((await http().post('/settings/probe/own-line').set(auth(admin.token))).status).toBe(200);
    const added = (await lines()).slice(before);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      action: 'PROBE_OWN_CHANGE',
      source: 'EXPLICIT',
      module: 'SETTINGS',
      actorName: null,
    });
    expect(added[0]!.requestId).toBeTruthy();
  });

  it('a failed write is a FAILURE line with the status; a refused one (403) is ACCESS_REFUSED', async () => {
    const before = (await lines()).length;
    expect((await http().post('/settings/probe/boom').set(auth(admin.token))).status).toBe(400);
    expect((await http().put('/settings/probe/forbidden').set(auth(plain.token))).status).toBe(403);
    const added = (await lines()).slice(before);
    expect(added.map((l) => [l.action, l.result, l.statusCode, l.actorName])).toEqual([
      ['POST /settings/probe/boom', 'FAILURE', 400, 'Meera Nair'],
      ['ACCESS_REFUSED', 'FAILURE', 403, 'Kiran Shah'],
    ]);
    expect(added[1]).toMatchObject({ module: 'SETTINGS', actionType: 'SECURITY', source: 'AUTO' });
    // the person who is allowed is not refused
    expect((await http().put('/settings/probe/forbidden').set(auth(admin.token))).status).toBe(200);
  });

  it('opening sensitive data writes a READ line with the record as a code; other reads write nothing', async () => {
    const before = (await lines()).length;
    expect((await http().get('/settings/probe/plain').set(auth(admin.token))).status).toBe(200);
    expect((await lines()).length).toBe(before);
    expect((await http().get('/settings/probe/secret').set(auth(admin.token))).status).toBe(200);
    const added = (await lines()).slice(before);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      action: 'PROBE_VIEW',
      entityType: 'PROBE',
      actionType: 'VIEW',
      source: 'READ',
      entityLabel: '2627/00418',
      actorName: 'Meera Nair',
      result: 'SUCCESS',
    });
  });

  it('a public write (no person yet) writes no request line; nothing breaks', async () => {
    const before = (await lines()).length;
    expect((await http().post('/settings/probe/public-write')).status).toBe(200);
    expect((await lines()).length).toBe(before);
  });

  it('an HQ write is logged in HQ’s own log with the HQ person named', async () => {
    const before = await owner.hqActivityLog.count({ where: { hqUserId: hq.id } });
    expect((await http().post('/indigo/probe/ok').set(auth(hq.token))).status).toBe(200);
    const rows = await owner.hqActivityLog.findMany({
      where: { hqUserId: hq.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({
      action: 'POST /indigo/probe/ok',
      actorName: 'Ravi Kulkarni',
      actorRole: 'HQ_ADMIN',
      module: 'HQ',
      result: 'SUCCESS',
      source: 'AUTO',
    });
  });

  it('a log line that cannot be written never breaks a hospital request, but does break an HQ one', async () => {
    const activity = app.get(ActivityService);
    const spy = jest
      .spyOn(activity, 'recordRequest')
      .mockRejectedValue(new Error('database is down'));
    try {
      expect((await http().post('/settings/probe/ok').set(auth(admin.token))).status).toBe(200);
      expect((await http().post('/indigo/probe/ok').set(auth(hq.token))).status).toBe(500);
    } finally {
      spy.mockRestore();
    }
  });
});
