import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { AuthRedisService } from '../auth/auth-redis.service';
import { PHARMACY_ADMIN_PERMISSIONS } from './pharmacy-roles';
import { PHARMACY_MODULE_CODE, PHARMACY_RATE_LIMITS } from './pharmacy-stock.config';

prepareTestEnv();
process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';

const NOW = new Date('2026-12-04T20:00:00Z');
const OUT_OF_THE_WAY = '100000';

/** Review fix 3: the Pharmacy upload, export and write routes are limited per person, like the login (HTTP, hospigo_test). */
describe('Pharmacy route rate limits (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let A: KitHospital;
  let t: Record<'adminOne' | 'adminTwo' | 'adminThree' | 'adminFour' | 'reader', string>;
  const http = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const set = (kind: 'write' | 'upload' | 'export', value: string) => {
    process.env[PHARMACY_RATE_LIMITS[kind].env] = value;
  };
  const writeCall = (token: string) =>
    http().post('/pharmacy/stock/write-offs').set(as(token)).send({}); // a 400: it still counts as a write

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    app.get(AuthRedisService).setKeyPrefix(`ratelimit-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('RLA');
    const pharmacy = await owner.module.findUniqueOrThrow({
      where: { code: PHARMACY_MODULE_CODE },
    });
    await owner.hospitalModuleSubscription.create({
      data: { tenantId: A.tenant, moduleId: pharmacy.id },
    });
    await owner.branchModule.create({
      data: { tenantId: A.tenant, branchId: A.main, moduleId: pharmacy.id, enabledByIndigo: true },
    });
    const role = (permissions: readonly string[]) => ({ permissions, scope: 'BRANCH' as const });
    const one = await kit.person(A, 'a1', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const two = await kit.person(A, 'a2', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const three = await kit.person(A, 'a3', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const four = await kit.person(A, 'a4', [A.main], role(PHARMACY_ADMIN_PERMISSIONS));
    const reader = await kit.person(A, 'rd', [A.main], role(['pharmacy.stock.read']));
    t = {
      adminOne: one.token(A.main),
      adminTwo: two.token(A.main),
      adminThree: three.token(A.main),
      adminFour: four.token(A.main),
      reader: reader.token(A.main),
    };
  });

  afterEach(() => {
    for (const kind of ['write', 'upload', 'export'] as const) set(kind, OUT_OF_THE_WAY);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  it('writes: the call after the limit is a 429 with Retry-After; another person and plain reads are not affected', async () => {
    set('write', '3');
    for (let i = 0; i < 3; i += 1) expect((await writeCall(t.adminOne)).status).toBe(400);
    const refused = await writeCall(t.adminOne);
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({
      statusCode: 429,
      code: 'PHARMACY_RATE_LIMITED',
      error: 'Too Many Requests',
    });
    // the wait is in the body too, so the screen can say "wait 42 seconds" (Part 19)
    expect(refused.body.retryAfterSec).toBe(Number(refused.headers['retry-after']));
    expect(Number(refused.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(Number(refused.headers['retry-after'])).toBeLessThanOrEqual(60);
    // another person of the same hospital has a count of their own
    expect((await writeCall(t.adminTwo)).status).toBe(400);
    // reading is never limited, even for the person who ran out
    for (let i = 0; i < 5; i += 1) {
      expect((await http().get('/pharmacy/stock/audits').set(as(t.adminOne))).status).toBe(200);
    }
  });

  it('uploads and exports have their own, separate counts', async () => {
    set('upload', '2');
    set('export', '2');
    const upload = () => http().post('/pharmacy/stock/opening-imports').set(as(t.adminOne));
    expect((await upload()).status).toBe(400); // no file: refused by the route, but it counted
    expect((await upload()).status).toBe(400);
    expect((await upload()).status).toBe(429);
    const exportMedicines = () => http().get('/pharmacy/medicines/export').set(as(t.adminOne));
    expect((await exportMedicines()).status).toBe(200);
    expect((await exportMedicines()).status).toBe(200);
    expect((await exportMedicines()).status).toBe(429);
    // the exhausted upload and export counts do not stop an ordinary write
    expect((await writeCall(t.adminOne)).status).toBe(400);
  });

  it('the billing money routes (sale, dues, return, shift) share the write limit: no flood of bills from one person', async () => {
    set('write', '4');
    const calls = [
      () => http().post('/pharmacy/sales').set(as(t.adminThree)).send({}),
      () => http().post('/pharmacy/sales/quote').set(as(t.adminThree)).send({}),
      () => http().post('/pharmacy/dues/settle').set(as(t.adminThree)).send({}),
      () => http().post('/pharmacy/shifts/open').set(as(t.adminThree)).send({}),
    ];
    for (const call of calls) expect((await call()).status).toBe(400);
    for (const call of calls) expect((await call()).status).toBe(429);
    // reading the bill list or the reports is not limited
    for (let i = 0; i < 5; i += 1) {
      expect((await http().get('/pharmacy/sales').set(as(t.adminThree))).status).toBe(200);
      expect((await http().get('/pharmacy/reports/daily-sales').set(as(t.adminThree))).status).toBe(
        200,
      );
    }
    // the report export has its own, smaller count
    set('export', '1');
    expect(
      (await http().get('/pharmacy/reports/gst-summary/export').set(as(t.adminFour))).status,
    ).toBe(200);
    const second = await http().get('/pharmacy/reports/gst-summary/export').set(as(t.adminFour));
    expect([second.status, second.body.code]).toEqual([429, 'PHARMACY_RATE_LIMITED']);
  });

  it('only a person who may call the route uses up a count: refused calls (403) never turn into 429', async () => {
    set('write', '2');
    for (let i = 0; i < 6; i += 1) {
      expect((await writeCall(t.reader)).status).toBe(403);
    }
    // and a request with no token is a 401, also not counted against anybody
    for (let i = 0; i < 4; i += 1) {
      expect((await http().post('/pharmacy/stock/write-offs').send({})).status).toBe(401);
    }
  });

  it('the limits come from config and an environment key', () => {
    expect(PHARMACY_RATE_LIMITS.write.perMinute).toBeGreaterThan(
      PHARMACY_RATE_LIMITS.upload.perMinute,
    );
    for (const kind of ['write', 'upload', 'export'] as const) {
      expect(PHARMACY_RATE_LIMITS[kind].env).toMatch(/^PHARMACY_RATE_LIMIT_[A-Z]+_PER_MIN$/);
    }
  });
});
