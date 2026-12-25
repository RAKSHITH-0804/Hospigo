import 'reflect-metadata';
import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createOwnerPrisma, createPgClient } from '../../database/db-test.util';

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

const SECRETS = [
  '2627/00418',
  'S-2627-0007',
  'Asha Rao',
  'secret reason text',
  'amount-4500',
  'fever',
];

describe('the HQ activity log never carries patient or money data (HTTP and database)', () => {
  jest.setTimeout(180_000);
  const owner = createOwnerPrisma();
  const stamp = Date.now();
  let app: INestApplication;
  let hospitalA = '';
  let hospitalB = '';
  let branchA = '';
  let branchB = '';
  let hqAdmin: { id: string; token: string };
  let hqStaff: { id: string; token: string };
  let hospitalToken = '';

  async function insertLine(
    tenant: string,
    branch: string,
    id: string,
    over: Record<string, unknown> = {},
  ) {
    const c = createPgClient('app');
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant]);
      await c.query(
        `INSERT INTO audit_logs (id, tenant_id, branch_id, action, entity_type, entity_id, entity_label, reason, metadata,
                                 actor_name, actor_role, module, action_type, result, status_code, source, created_at)
         VALUES ($1, $2, $3, $4, 'patient', 'someinternalid', $5, 'secret reason text',
                 '{"patientName":"Asha Rao","amount":"amount-4500","note":"fever"}'::jsonb,
                 $6, $7, $8, $9, $10, $11, 'AUTO', $12)`,
        [
          id,
          tenant,
          branch,
          over.action ?? 'PATIENT_VIEW',
          over.label ?? '2627/00418',
          over.name ?? 'Meera Nair',
          over.role ?? 'SUPER_ADMIN',
          over.module ?? 'PATIENTS',
          over.type ?? 'VIEW',
          over.result ?? 'SUCCESS',
          over.status ?? 200,
          over.at,
        ],
      );
      await c.query('COMMIT');
    } catch (error) {
      await c.query('ROLLBACK');
      throw error;
    } finally {
      await c.end();
    }
  }

  beforeAll(async () => {
    const { AppModule } = await import('../../app.module');
    const { TokenService } = await import('../auth/token.service');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
    const tokens = app.get(TokenService);
    const make = async (label: string) =>
      owner.hospital.create({
        data: {
          code: `ACTQ_${label}_${stamp}`,
          name: `Hq Feed ${label}`,
          isTest: true,
          branches: {
            create: [
              { code: 'MAIN', name: 'Main', isMain: true, accessCode: `actq-${label}-${stamp}` },
            ],
          },
        },
        include: { branches: true },
      });
    const a = await make('A');
    const b = await make('B');
    hospitalA = a.id;
    hospitalB = b.id;
    branchA = a.branches[0]!.id;
    branchB = b.branches[0]!.id;
    const mkHq = async (label: string, role: 'OWNER' | 'EMPLOYEE') => {
      const u = await owner.hqUser.create({
        data: {
          email: `actq-hq-${label}-${stamp}@example.test`,
          displayName: `Ravi ${label}`,
          passwordHash: 'x',
          indigoRole: role,
          mustChangePassword: false,
        },
      });
      return { id: u.id, token: tokens.signHqAccess({ userId: u.id }) };
    };
    hqAdmin = await mkHq('admin', 'OWNER');
    hqStaff = await mkHq('staff', 'EMPLOYEE');
    const user = await owner.user.create({
      data: {
        tenantId: hospitalA,
        code: `ACTQ${stamp}`.slice(0, 40),
        email: `actq_${stamp}@example.test`,
        displayName: 'Hospital Person',
        passwordHash: 'x',
      },
    });
    await owner.userBranch.create({
      data: { tenantId: hospitalA, userId: user.id, branchId: branchA },
    });
    hospitalToken = tokens.signHospitalAccess({
      tenantId: hospitalA,
      userId: user.id,
      branchId: branchA,
    });

    const day = (d: number, h = 10) =>
      `2026-11-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00Z`;
    await insertLine(hospitalA, branchA, 'q01', {
      at: day(10),
      name: 'Meera Nair',
      module: 'PATIENTS',
      type: 'VIEW',
    });
    await insertLine(hospitalA, branchA, 'q02', {
      at: day(11),
      name: 'Kiran Shah',
      role: 'BRANCH_ADMIN',
      module: 'PHARMACY',
      type: 'PRINT',
      action: 'PHARMACY_BILL_PRINT',
      label: 'S-2627-0007',
    });
    await insertLine(hospitalB, branchB, 'q03', {
      at: day(12),
      name: 'Other Person',
      module: 'OPD',
      type: 'CREATE',
      action: 'VISIT_CREATE',
      result: 'FAILURE',
      status: 403,
    });
    await insertLine(hospitalB, branchB, 'q04', {
      at: day(13),
      name: 'Other Person',
      module: 'AUTH',
      type: 'LOGIN',
      action: 'AUTH_LOGIN_SUCCESS',
    });
    // an HQ line about hospital B, and one of HQ's own
    await owner.hqActivityLog.create({
      data: {
        id: 'q05',
        hqUserId: hqAdmin.id,
        tenantId: hospitalB,
        action: 'INDIGO_MODULES_CHANGE',
        entityType: 'hospital',
        detail: { secretDetail: 'amount-4500' },
        createdAt: new Date(day(14)),
        module: 'HQ',
        actionType: 'ACCESS',
      },
    });
    await owner.hqActivityLog.create({
      data: {
        id: 'q06',
        hqUserId: hqAdmin.id,
        action: 'AUTH_LOGIN_SUCCESS',
        entityType: 'auth',
        createdAt: new Date(day(15)),
        module: 'AUTH',
        actionType: 'LOGIN',
        source: 'AUTH',
      },
    });
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  // the seeded lines are from November; later lines (other tests, this run) are left out so the first page holds ours
  const get = (token: string, query = '') =>
    request(app.getHttpServer())
      .get(
        `/indigo/activity${query.includes('to=') ? query : `${query}${query ? '&' : '?'}to=2026-11-30`}`,
      )
      .set({ Authorization: `Bearer ${token}` });
  const ids = (res: request.Response) =>
    (res.body.items as Array<{ id: string }>).map((i) => i.id).filter((id) => /^q\d\d$/.test(id));

  it('HQ sees every hospital and HQ’s own lines, newest first, and only the safe fields', async () => {
    const res = await get(hqAdmin.token);
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual(['q06', 'q05', 'q04', 'q03', 'q02', 'q01']);
    const one = res.body.items.find((i: { id: string }) => i.id === 'q02');
    expect(Object.keys(one).sort()).toEqual(
      [
        'action',
        'actionType',
        'actorName',
        'actorRole',
        'at',
        'hospital',
        'id',
        'module',
        'result',
        'statusCode',
        'entityType',
      ].sort(),
    );
    expect(one).toMatchObject({
      hospital: 'Hq Feed A',
      actorName: 'Kiran Shah',
      module: 'PHARMACY',
    });
    expect(res.body.items.find((i: { id: string }) => i.id === 'q06').hospital).toBeNull();
    // never a UHID, a bill number, a patient name, an amount, a reason or a note
    const text = JSON.stringify(res.body);
    for (const secret of SECRETS) {
      expect(text).not.toContain(secret);
    }
  });

  it('the database role behind HQ cannot read the sensitive columns, even by asking for them', async () => {
    const hq = createPgClient('hq');
    await hq.connect();
    try {
      // the HQ login has no read access to the table at all
      await expect(hq.query('SELECT id FROM audit_logs LIMIT 1')).rejects.toThrow(
        /permission denied/i,
      );
      // the function returns exactly these columns
      const res = await hq.query(
        // this file's own two hospitals only: other test files write their own lines to the same database
        `SELECT * FROM hq_activity_feed($1::text[], NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 100)`,
        [[hospitalA, hospitalB]],
      );
      expect(res.fields.map((f) => f.name)).toEqual([
        'id',
        'created_at',
        'tenant_id',
        'actor_name',
        'actor_role',
        'module',
        'action',
        'action_type',
        'result',
        'status_code',
        'entity_type',
        'source',
      ]);
      const text = JSON.stringify(res.rows);
      for (const secret of SECRETS) {
        expect(text).not.toContain(secret);
      }
      expect(res.rows.length).toBeGreaterThan(3);
      expect(
        res.rows.filter((r) => r.tenant_id !== hospitalA && r.tenant_id !== hospitalB),
      ).toEqual([]);
    } finally {
      await hq.end();
    }
    // and the function's own owner role cannot read them either (defence in depth)
    const own = createPgClient('owner');
    await own.connect();
    try {
      await own.query('BEGIN');
      await own.query('SET LOCAL ROLE hospigo_security');
      for (const column of ['entity_label', 'entity_id', 'reason', 'metadata', 'branch_id']) {
        await own.query('SAVEPOINT s');
        await expect(own.query(`SELECT ${column} FROM audit_logs LIMIT 1`)).rejects.toThrow(
          /permission denied/i,
        );
        await own.query('ROLLBACK TO SAVEPOINT s');
      }
    } finally {
      await own.query('ROLLBACK').catch(() => undefined);
      await own.end();
    }
  });

  it('filters by hospital, person, role, module, kind, result, day range and search; refuses odd input', async () => {
    const q = async (query: string) => ids(await get(hqAdmin.token, query));
    expect(await q(`?hospital=${hospitalA}`)).toEqual(['q02', 'q01']);
    expect(await q(`?hospital=${hospitalB}`)).toEqual(['q05', 'q04', 'q03']);
    expect(await q('?user=kiran')).toEqual(['q02']);
    expect(await q('?role=BRANCH_ADMIN')).toEqual(['q02']);
    expect(await q('?module=AUTH')).toEqual(['q06', 'q04']);
    expect(await q('?type=PRINT')).toEqual(['q02']);
    expect(await q('?result=FAILURE')).toEqual(['q03']);
    expect(await q('?from=2026-11-11&to=2026-11-12')).toEqual(['q03', 'q02']);
    expect(await q('?q=pharmacy_bill')).toEqual(['q02']);
    // searching for a UHID or a bill number finds nothing: HQ cannot look patients up
    expect(await q('?q=2627')).toEqual([]);
    for (const [query, field] of [
      ['?module=NOPE', 'module'],
      ['?hospital=a%20b', 'hospital'],
      ['?cursor=zzz', 'cursor'],
      ['?size=500', 'size'],
    ] as const) {
      const res = await get(hqAdmin.token, query);
      expect([query, res.status, res.body.field]).toEqual([query, 400, field]);
    }
  });

  it('pages without gaps or repeats across the hospital and the HQ lines', async () => {
    const seen: string[] = [];
    let cursor = '';
    for (let i = 0; i < 8; i += 1) {
      const res = await get(
        hqAdmin.token,
        `?to=2026-11-30&size=2${cursor ? `&cursor=${cursor}` : ''}`,
      );
      expect(res.status).toBe(200);
      seen.push(...ids(res));
      if (!res.body.nextCursor) {
        break;
      }
      cursor = res.body.nextCursor;
    }
    expect(seen).toEqual(['q06', 'q05', 'q04', 'q03', 'q02', 'q01']);
  });

  it('only an HQ Admin reads it; HQ Staff get 403, a hospital token 401; opening it is an HQ line', async () => {
    expect((await get(hqStaff.token)).status).toBe(403);
    expect((await get(hospitalToken)).status).toBe(401);
    expect((await request(app.getHttpServer()).get('/indigo/activity')).status).toBe(401);
    const view = await owner.hqActivityLog.findFirst({
      where: { hqUserId: hqAdmin.id, action: 'ACTIVITY_LOG_VIEW' },
    });
    expect(view).toMatchObject({ source: 'READ', actorName: 'Ravi admin', actorRole: 'HQ_ADMIN' });
    const filters = await request(app.getHttpServer())
      .get('/indigo/activity/filters')
      .set({ Authorization: `Bearer ${hqAdmin.token}` });
    expect(filters.status).toBe(200);
    expect(filters.body.hospitals.map((h: { id: string }) => h.id)).toEqual(
      expect.arrayContaining([hospitalA, hospitalB]),
    );
  });
});
