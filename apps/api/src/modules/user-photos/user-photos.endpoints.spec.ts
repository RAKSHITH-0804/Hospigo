import 'reflect-metadata';
import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createOwnerPrisma } from '../../database/db-test.util';
import { makeGif, makeJpeg, makePng, makeSvg, makeWebp } from '../images/image-test.util';
import { STORAGE_SERVICE, type StorageService } from '../storage/storage.service';
import { HQ_PHOTO_PREFIX, PHOTO_LIMITS } from './user-photos.config';

loadEnv({ path: path.resolve(process.cwd(), '../../.env') });
loadEnv({ path: path.resolve(process.cwd(), '.env') });

function testUrl(envKey: string, owner = false): string {
  const raw = process.env[envKey];
  if (!raw) {
    throw new Error(`${envKey} is required for the photo tests`);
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

type Person = { id: string; token: string };
type Hospital = { tenant: string; a: Person; b: Person };

describe('profile photos (HTTP)', () => {
  jest.setTimeout(180_000);
  const owner = createOwnerPrisma();
  const stamp = Date.now();
  let app: INestApplication;
  let storage: StorageService;
  let tokens: import('../auth/token.service').TokenService;
  let H1: Hospital;
  let H2: Hospital;
  let hqA: { id: string; token: string };
  let hqB: { id: string; token: string };
  const tenants: string[] = [];

  async function seedHospital(label: string): Promise<Hospital> {
    const hospital = await owner.hospital.create({
      data: {
        code: `PH_${label}_${stamp}`,
        name: `Photos ${label}`,
        isTest: true,
        branches: {
          create: [
            { code: 'MAIN', name: 'Main', isMain: true, accessCode: `ph-${label}-${stamp}` },
          ],
        },
      },
      include: { branches: true },
    });
    tenants.push(hospital.id);
    const branchId = hospital.branches[0]!.id;
    const person = async (key: string): Promise<Person> => {
      const u = await owner.user.create({
        data: {
          tenantId: hospital.id,
          code: `${key}${label}${stamp}`.slice(0, 40),
          email: `ph_${key}_${label}_${stamp}@example.test`,
          displayName: `Person ${key} ${label}`,
          passwordHash: 'x',
        },
      });
      await owner.userBranch.create({ data: { tenantId: hospital.id, userId: u.id, branchId } });
      return {
        id: u.id,
        token: tokens.signHospitalAccess({ tenantId: hospital.id, userId: u.id, branchId }),
      };
    };
    return { tenant: hospital.id, a: await person('a'), b: await person('b') };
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
    tokens = app.get(TokenService);
    storage = app.get(STORAGE_SERVICE);
    H1 = await seedHospital('1');
    H2 = await seedHospital('2');
    const mkHq = async (label: string) => {
      const u = await owner.hqUser.create({
        data: {
          email: `ph-hq-${label}-${stamp}@example.test`,
          displayName: `HQ ${label}`,
          passwordHash: 'x',
          indigoRole: 'OWNER',
          mustChangePassword: false,
        },
      });
      return { id: u.id, token: tokens.signHqAccess({ userId: u.id }) };
    };
    hqA = await mkHq('a');
    hqB = await mkHq('b');
  });

  afterAll(async () => {
    const rows = await owner.userPhoto.findMany({ where: { tenantId: { in: tenants } } });
    for (const row of rows) {
      if (row.storageKey) {
        await storage.delete(row.tenantId, row.storageKey).catch(() => undefined);
      }
    }
    const hqRows = await owner.hqUserPhoto.findMany({
      where: { hqUserId: { in: [hqA?.id, hqB?.id].filter((x): x is string => !!x) } },
    });
    for (const row of hqRows) {
      if (row.storageKey) {
        await storage.delete(HQ_PHOTO_PREFIX, row.storageKey).catch(() => undefined);
      }
    }
    await app.close();
    await owner.$disconnect();
  });

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const put = (token: string, bytes: Buffer, name = 'me.png', type = 'image/png') =>
    http()
      .put('/account/photo')
      .set(auth(token))
      .attach('file', bytes, { filename: name, contentType: type });
  const photoRow = (tenantId: string, userId: string) =>
    owner.userPhoto.findFirst({ where: { tenantId, userId } });
  const lines = (tenantId: string, userId: string) =>
    owner.auditLog.findMany({
      where: { tenantId, entityType: 'USER_PHOTO', entityId: userId },
      orderBy: { createdAt: 'asc' },
    });

  it('adds a photo, serves it privately to the same hospital only, and keeps no public address', async () => {
    const png = makePng(128, 128, 40);
    const res = await put(H1.a.token, png);
    expect(res.status).toBe(200);
    expect(res.body.sha256).toMatch(/^[0-9a-f]{64}$/);
    const row = await photoRow(H1.tenant, H1.a.id);
    expect(row?.sha256).toBe(res.body.sha256);
    expect(row?.contentType).toBe('image/png');
    expect(await storage.exists(H1.tenant, row!.storageKey!)).toBe(true);

    // the owner and a colleague of the same hospital can see it
    for (const who of [H1.a, H1.b]) {
      const got = await http()
        .get(`/account/photo/${H1.a.id}`)
        .set(auth(who.token))
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(got.status).toBe(200);
      expect(got.headers['content-type']).toBe('image/png');
      expect(got.headers['cache-control']).toMatch(/^private/);
      expect(got.headers['x-content-type-options']).toBe('nosniff');
      expect((got.body as Buffer).equals(png)).toBe(true);
    }
    // another hospital, no token, and an HQ token get nothing
    expect((await http().get(`/account/photo/${H1.a.id}`).set(auth(H2.a.token))).status).toBe(404);
    expect((await http().get(`/account/photo/${H1.a.id}`)).status).toBe(401);
    expect((await http().get(`/account/photo/${H1.a.id}`).set(auth(hqA.token))).status).toBe(401);
    // a person without a photo is a plain 404; a bad id cannot exist
    expect((await http().get(`/account/photo/${H1.b.id}`).set(auth(H1.a.token))).status).toBe(404);
    expect((await http().get('/account/photo/..%2Fx').set(auth(H1.a.token))).status).toBe(404);
  });

  it('decides by the real bytes: JPG and PNG only, 2 MB, a size range, a whole file', async () => {
    const reason = (res: request.Response) => res.body?.reason ?? res.body?.message?.reason;
    // a PNG named .jpg and declared as jpeg is accepted as the PNG it really is
    const disguised = await put(H1.b.token, makePng(100, 100), 'x.jpg', 'image/jpeg');
    expect(disguised.status).toBe(200);
    expect((await photoRow(H1.tenant, H1.b.id))?.contentType).toBe('image/png');
    const jpeg = await put(H1.b.token, makeJpeg(100, 100), 'x.png', 'image/png');
    expect(jpeg.status).toBe(200);
    expect((await photoRow(H1.tenant, H1.b.id))?.contentType).toBe('image/jpeg');

    const refused: Array<[string, Buffer, string?]> = [
      ['webp', makeWebp(100, 100)],
      ['gif', makeGif()],
      ['svg', makeSvg(), 'a.png'],
      ['empty', Buffer.alloc(0)],
      ['text named png', Buffer.from('not a picture at all', 'utf8'), 'a.png'],
      ['too small', makePng(32, 32)],
      ['too many pixels', makePng(PHOTO_LIMITS.maxSidePx + 1, 100)],
      ['cut off', makePng(100, 100, 200).subarray(0, 60)],
    ];
    for (const [label, bytes, name] of refused) {
      const res = await put(H1.b.token, bytes, name ?? 'a.png');
      expect([label, res.status]).toEqual([label, 400]);
    }
    const big = await put(H1.b.token, makePng(100, 100, PHOTO_LIMITS.maxBytes + 10));
    expect(big.status).toBe(400);
    expect(JSON.stringify(big.body)).toContain('TOO_BIG');
    // just under the limit is fine
    const ok = await put(H1.b.token, makePng(100, 100, PHOTO_LIMITS.maxBytes - 4096));
    expect(ok.status).toBe(200);
    expect(reason(big)).toBeDefined();
    expect((await http().put('/account/photo').set(auth(H1.b.token))).status).toBe(400);
  });

  it('change deletes the old bytes; remove deletes the bytes and keeps the audit line; me shows the version', async () => {
    const first = await put(H2.a.token, makePng(90, 90, 10));
    expect(first.status).toBe(200);
    const oldKey = (await photoRow(H2.tenant, H2.a.id))!.storageKey!;
    const me1 = await http().get('/auth/me').set(auth(H2.a.token));
    expect(me1.body.photoVersion).toBe(first.body.sha256.slice(0, 12));

    const second = await put(H2.a.token, makeJpeg(90, 90));
    expect(second.status).toBe(200);
    const row = (await photoRow(H2.tenant, H2.a.id))!;
    expect(row.storageKey).not.toBe(oldKey);
    expect(await storage.exists(H2.tenant, oldKey)).toBe(false);
    expect(await storage.exists(H2.tenant, row.storageKey!)).toBe(true);

    const gone = await http().delete('/account/photo').set(auth(H2.a.token));
    expect(gone.status).toBe(200);
    expect(await storage.exists(H2.tenant, row.storageKey!)).toBe(false);
    const after = (await photoRow(H2.tenant, H2.a.id))!;
    expect([after.storageKey, after.contentType, after.byteSize, after.sha256]).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect((await http().get(`/account/photo/${H2.a.id}`).set(auth(H2.b.token))).status).toBe(404);
    expect((await http().get('/auth/me').set(auth(H2.a.token))).body.photoVersion).toBeNull();
    // removing again is quiet and writes no second line
    expect((await http().delete('/account/photo').set(auth(H2.a.token))).status).toBe(200);

    const trail = await lines(H2.tenant, H2.a.id);
    expect(trail.map((l) => l.action)).toEqual([
      'USER_PHOTO_ADD',
      'USER_PHOTO_CHANGE',
      'USER_PHOTO_REMOVE',
    ]);
    // the line names who and what, never the picture
    expect(trail.every((l) => l.actorUserId === H2.a.id)).toBe(true);
    expect(JSON.stringify(trail.map((l) => l.metadata))).not.toMatch(/storageKey|sha256/i);
  });

  it('HQ people have their own photo, seen by HQ only; hospital tokens cannot reach it', async () => {
    const put2 = (token: string, bytes: Buffer) =>
      http()
        .put('/indigo/me/photo')
        .set(auth(token))
        .attach('file', bytes, { filename: 'me.png', contentType: 'image/png' });
    const res = await put2(hqA.token, makePng(120, 120, 20));
    expect(res.status).toBe(200);
    expect((await put2(hqA.token, makeWebp(100, 100))).status).toBe(400);
    expect((await put2(H1.a.token, makePng(120, 120))).status).toBe(401);
    expect((await http().get(`/indigo/me/photo/${hqA.id}`).set(auth(hqB.token))).status).toBe(200);
    expect((await http().get(`/indigo/me/photo/${hqA.id}`).set(auth(H1.a.token))).status).toBe(401);
    expect((await http().get(`/indigo/me/photo/${hqA.id}`)).status).toBe(401);
    expect((await http().get('/auth/me').set(auth(hqA.token))).body.photoVersion).toBe(
      res.body.sha256.slice(0, 12),
    );
    const key = (await owner.hqUserPhoto.findUnique({ where: { hqUserId: hqA.id } }))!.storageKey!;
    expect(await storage.exists(HQ_PHOTO_PREFIX, key)).toBe(true);
    expect((await http().delete('/indigo/me/photo').set(auth(hqA.token))).status).toBe(200);
    expect(await storage.exists(HQ_PHOTO_PREFIX, key)).toBe(false);
    expect((await http().get(`/indigo/me/photo/${hqA.id}`).set(auth(hqB.token))).status).toBe(404);
    const log = await owner.hqActivityLog.findMany({
      where: { hqUserId: hqA.id, entityType: 'USER_PHOTO' },
      orderBy: { createdAt: 'asc' },
    });
    expect(log.map((l) => l.action)).toEqual(['USER_PHOTO_ADD', 'USER_PHOTO_REMOVE']);
  });
});
