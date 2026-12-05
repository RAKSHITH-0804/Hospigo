import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { AuthRedisService } from '../auth/auth-redis.service';
import { PHARMACY_PACK_UNITS } from './pharmacy-medicines.config';
import { PHARMACY_ADMIN_PERMISSIONS } from './pharmacy-roles';
import { PHARMACY_MODULE_CODE } from './pharmacy-stock.config';

prepareTestEnv();
process.env.AUTH_IP_RATE_LIMIT_PER_MIN = '1000';

/**
 * Pharmacy P1-1b: the three-level pack structure of a medicine (unit, pack, box) and the loose-selling flag,
 * over HTTP (hospigo_test). Stock is always kept in the smallest unit; this only describes the packs.
 */
describe('Pharmacy medicine pack structure (HTTP, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let A: KitHospital;
  let admin: string;
  let seq = 0;
  const http = () => request(app.getHttpServer());
  const auth = {
    get Authorization() {
      return `Bearer ${admin}`;
    },
  };
  const code = () => `PK${Date.now().toString(36)}${(seq += 1)}`.toUpperCase();
  const create = (body: Record<string, unknown>) =>
    http()
      .post('/pharmacy/medicines')
      .set(auth)
      .send({ code: code(), name: 'Pack test', ...body });
  const put = (id: string, body: Record<string, unknown>) =>
    http().put(`/pharmacy/medicines/${id}`).set(auth).send(body);

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    app.get(AuthRedisService).setKeyPrefix(`pharm-pack-${Date.now()}:`);
    const kit = createKit(owner, booted.tokens);
    A = await kit.hospital('PKA');
    const pharmacy = await owner.module.findUniqueOrThrow({
      where: { code: PHARMACY_MODULE_CODE },
    });
    await owner.hospitalModuleSubscription.create({
      data: { tenantId: A.tenant, moduleId: pharmacy.id },
    });
    await owner.branchModule.create({
      data: { tenantId: A.tenant, branchId: A.main, moduleId: pharmacy.id, enabledByIndigo: true },
    });
    const person = await kit.person(A, 'padm', [A.main], {
      permissions: PHARMACY_ADMIN_PERMISSIONS,
      scope: 'BRANCH',
    });
    admin = person.token(A.main);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  it('a medicine added with only a code and a name is a single-unit pack with no box, not sold loose', async () => {
    const res = await create({});
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      unitsPerPack: 1,
      packsPerBox: null,
      packUnit: null,
      canBeSoldLoose: false,
    });
  });

  it('three levels are kept as given: 15 tablets a strip, 10 strips a box, sold loose', async () => {
    const res = await create({
      unit: 'TABLET',
      unitsPerPack: 15,
      packUnit: 'STRIP',
      packsPerBox: 10,
      canBeSoldLoose: true,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      unit: 'TABLET',
      unitsPerPack: 15,
      packUnit: 'STRIP',
      packsPerBox: 10,
      canBeSoldLoose: true,
    });
  });

  it('when "sold loose" is not given it follows the pack: several units loose, one unit not', async () => {
    expect((await create({ unitsPerPack: 10 })).body.canBeSoldLoose).toBe(true);
    expect((await create({ unitsPerPack: 1 })).body.canBeSoldLoose).toBe(false);
  });

  it('a single-unit pack cannot be sold loose (400), on add and on change', async () => {
    const bad = await create({ unitsPerPack: 1, canBeSoldLoose: true });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ field: 'canBeSoldLoose', reason: 'LOOSE_NEEDS_MANY_UNITS' });
    const med = (await create({ unitsPerPack: 10 })).body as { id: string };
    const change = await put(med.id, { unitsPerPack: 1, canBeSoldLoose: true });
    expect(change.status).toBe(400);
    expect(change.body.reason).toBe('LOOSE_NEEDS_MANY_UNITS');
  });

  it('changing the units per pack to 1 switches loose selling off by itself', async () => {
    const med = (await create({ unitsPerPack: 10 })).body as { id: string };
    const res = await put(med.id, { unitsPerPack: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ unitsPerPack: 1, canBeSoldLoose: false });
  });

  it('the box level and the pack name can be cleared with null', async () => {
    const med = (await create({ unitsPerPack: 10, packUnit: 'BLISTER', packsPerBox: 5 })).body as {
      id: string;
    };
    const res = await put(med.id, { packUnit: null, packsPerBox: null });
    expect(res.body).toMatchObject({ packUnit: null, packsPerBox: null });
  });

  it('refuses bad pack values with the field and a plain reason (400)', async () => {
    const bad = async (body: Record<string, unknown>, field: string, reason: string) => {
      const res = await create(body);
      expect({ body, status: res.status, field: res.body.field, reason: res.body.reason }).toEqual({
        body,
        status: 400,
        field,
        reason,
      });
    };
    await bad({ packsPerBox: 0 }, 'packsPerBox', 'OUT_OF_RANGE');
    await bad({ packsPerBox: -2 }, 'packsPerBox', 'OUT_OF_RANGE');
    await bad({ packsPerBox: 1.5 }, 'packsPerBox', 'NUMBER_INVALID');
    await bad({ packsPerBox: 100000 }, 'packsPerBox', 'OUT_OF_RANGE');
    await bad({ packUnit: 'BUCKET' }, 'packUnit', 'PACK_UNIT_INVALID');
    await bad({ packUnit: 'strip' }, 'packUnit', 'PACK_UNIT_INVALID');
    await bad({ canBeSoldLoose: 'yes' }, 'canBeSoldLoose', 'LOOSE_INVALID');
    await bad({ unitsPerPack: 0 }, 'unitsPerPack', 'OUT_OF_RANGE');
  });

  it('the list answer carries the pack names the API accepts', async () => {
    const res = await http().get('/pharmacy/medicines').set(auth).query({ pageSize: '1' });
    expect(res.body.packUnits).toEqual([...PHARMACY_PACK_UNITS]);
  });

  it('the structure lock is wired in one place: with no stock batch yet, the structure can still change', async () => {
    const med = (await create({ unit: 'TABLET', unitsPerPack: 10, packsPerBox: 4 })).body as {
      id: string;
    };
    const res = await put(med.id, { unit: 'CAPSULE', unitsPerPack: 20, packsPerBox: 6 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ unit: 'CAPSULE', unitsPerPack: 20, packsPerBox: 6 });
  });
  it('once the medicine has a stock batch the structure is locked (409), while name, loose flag and the same values are still accepted', async () => {
    const med = (
      await create({ unit: 'TABLET', unitsPerPack: 10, packsPerBox: 4, canBeSoldLoose: true })
    ).body as { id: string };
    await owner.pharmacyStockBatch.create({
      data: {
        tenantId: A.tenant,
        branchId: A.main,
        medicineId: med.id,
        batchNumber: `LOCK${Date.now().toString(36)}`.toUpperCase(),
        expiryDate: new Date('2031-01-31T00:00:00Z'),
        unitsPerPack: 10,
        packsPerBox: 4,
        costPerPackPaise: 100,
        mrpPerPackPaise: 200,
      },
    });
    for (const change of [
      { unitsPerPack: 20 },
      { packsPerBox: 5 },
      { packsPerBox: null },
      { unit: 'CAPSULE' },
    ]) {
      const res = await put(med.id, change);
      expect({ change, status: res.status, reason: res.body.reason }).toEqual({
        change,
        status: 409,
        reason: 'PACK_STRUCTURE_LOCKED',
      });
    }
    // nothing changed
    const same = await put(med.id, { unit: 'TABLET', unitsPerPack: 10, packsPerBox: 4 });
    expect(same.status).toBe(200);
    const renamed = await put(med.id, {
      name: 'Renamed after stock',
      canBeSoldLoose: false,
      packUnit: 'STRIP',
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({
      name: 'Renamed after stock',
      canBeSoldLoose: false,
      unitsPerPack: 10,
      packsPerBox: 4,
    });
  });
});
