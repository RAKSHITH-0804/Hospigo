import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma, createPgClient } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { IpdOccupancy } from './ipd-occupancy';

prepareTestEnv();

type Cast = { h: KitHospital; admin: string; east: string; desk: string; nobody: string };
type Setup = {
  today: string;
  categories: {
    id: string;
    name: string;
    active: boolean;
    ratePaise: number | null;
    next: { ratePaise: number; effectiveFrom: string } | null;
    rates: { ratePaise: number; effectiveFrom: string }[];
    wardCount: number;
  }[];
  wards: {
    id: string;
    name: string;
    categoryId: string;
    gender: string;
    active: boolean;
    beds: { id: string; bedNo: number; active: boolean }[];
  }[];
  settings: Record<string, number>;
};

// 24 Nov 2026, 10:00 in Asia/Kolkata
const NOW = new Date('2026-11-24T04:30:00Z');

describe('IPD setup and bed board (hospigo_test)', () => {
  jest.setTimeout(90_000);

  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  let A: Cast;
  let B: Cast;

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const get = (path: string, token: string) => http().get(`/ipd/${path}`).set(auth(token));
  const post = (path: string, token: string, body: object = {}) =>
    http().post(`/ipd/${path}`).set(auth(token)).send(body);
  const put = (path: string, token: string, body: object = {}) =>
    http().put(`/ipd/${path}`).set(auth(token)).send(body);
  const setup = async (token: string) => (await get('setup', token).expect(200)).body as Setup;

  async function hospital(label: string): Promise<Cast> {
    const h = await kit.hospital(label);
    const ipd = await owner.module.upsert({
      where: { code: 'IPD' },
      create: { code: 'IPD', name: 'Inpatient' },
      update: { isActive: true },
    });
    await owner.hospitalModuleSubscription.create({
      data: { tenantId: h.tenant, moduleId: ipd.id },
    });
    for (const branchId of [h.main, h.east]) {
      await owner.branchModule.create({
        data: { tenantId: h.tenant, branchId, moduleId: ipd.id, enabledByIndigo: true },
      });
    }
    const cast = await kit.cast(h);
    const east = await kit.person(h, 'eastsetup', [h.east], {
      permissions: ['ipd.setup.write', 'ipd.board.read'],
      scope: 'BRANCH',
    });
    const desk = await kit.person(h, 'desk', [h.main], {
      permissions: ['ipd.board.read', 'ipd.admissions.read', 'ipd.beds.allot'],
      scope: 'BRANCH',
    });
    return {
      h,
      admin: cast.admin,
      east: east.token(h.east),
      desk: desk.token(h.main),
      nobody: cast.nobody,
    };
  }

  async function category(c: Cast, name: string, ratePaise = 100_000, token = c.admin) {
    return (await post('categories', token, { name, ratePaise }).expect(201)).body.id as string;
  }

  const ward = (c: Cast, body: object, token = c.admin) => post('wards', token, body);

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
    A = await hospital('WA');
    B = await hospital('WB');
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  // ------------------------------------------------------------------ who may

  it('changing needs ipd.setup.write, the board needs ipd.board.read, and both need a token', async () => {
    await http().get('/ipd/setup').expect(401);
    await http().get('/ipd/bed-board').expect(401);
    for (const token of [A.desk, A.nobody]) {
      await get('setup', token).expect(403);
      await post('categories', token, { name: 'X', ratePaise: 1 }).expect(403);
      await post('wards/bulk', token, {}).expect(403);
      await put('settings', token, {}).expect(403);
    }
    await get('bed-board', A.desk).expect(200);
    await get('bed-board', A.nobody).expect(403);
  });

  // ------------------------------------------------------------------ categories and rates

  it('a category has a rate from today; a change adds a row and never edits an old one', async () => {
    const id = await category(A, 'General', 120_000);
    await post(`categories/${id}/rates`, A.admin, {
      ratePaise: 150_000,
      effectiveFrom: '2026-12-01',
    }).expect(201);
    let row = (await setup(A.admin)).categories.find((c) => c.id === id)!;
    expect(row).toMatchObject({
      ratePaise: 120_000,
      next: { ratePaise: 150_000, effectiveFrom: '2026-12-01' },
    });
    // a correction of the coming rate is one more row for the same date, and it is the one shown
    await post(`categories/${id}/rates`, A.admin, {
      ratePaise: 155_000,
      effectiveFrom: '2026-12-01',
    }).expect(201);
    expect((await setup(A.admin)).categories.find((c) => c.id === id)!.next).toMatchObject({
      ratePaise: 155_000,
    });
    // a second change for the same day is one more row, and the newest one counts
    await post(`categories/${id}/rates`, A.admin, {
      ratePaise: 130_000,
      effectiveFrom: '2026-11-24',
    }).expect(201);
    row = (await setup(A.admin)).categories.find((c) => c.id === id)!;
    expect(row.ratePaise).toBe(130_000);
    expect(row.rates).toHaveLength(4);
    const past = await post(`categories/${id}/rates`, A.admin, {
      ratePaise: 1,
      effectiveFrom: '2026-11-23',
    }).expect(400);
    expect(past.body.reason).toBe('DATE_IN_PAST');
    const where = { tenantId: A.h.tenant, categoryId: id };
    await expect(owner.ipdRoomRate.updateMany({ where, data: { ratePaise: 1 } })).rejects.toThrow(
      /append-only/,
    );
    await expect(owner.ipdRoomRate.deleteMany({ where })).rejects.toThrow(/append-only/);
    expect(await owner.ipdRoomRate.count({ where })).toBe(4);
  });

  it('refuses bad input and a name in use', async () => {
    const reason = async (body: object) =>
      (await post('categories', A.admin, body).expect(400)).body.reason as string;
    expect(await reason({ ratePaise: 1 })).toBe('REQUIRED');
    expect(await reason({ name: '<b>', ratePaise: 1 })).toBe('NOT_PLAIN_TEXT');
    expect(await reason({ name: 'Y', ratePaise: -1 })).toBe('OUT_OF_RANGE');
    expect(await reason({ name: 'Y', ratePaise: 1.5 })).toBe('NOT_A_WHOLE_NUMBER');
    expect(await reason({ name: 'Y', ratePaise: 1, branchId: B.h.main })).toBe('UNKNOWN_FIELD');
    await category(A, 'Special');
    const taken = await post('categories', A.admin, { name: 'special', ratePaise: 1 }).expect(409);
    expect(taken.body.reason).toBe('NAME_USED');
  });

  // ------------------------------------------------------------------ wards, rooms and beds

  it('a ward gets numbered beds; one bed makes a single room; beds can be added', async () => {
    const categoryId = await category(A, 'Deluxe');
    const id = (
      await ward(A, { name: 'Male 1', categoryId, gender: 'MALE_ONLY', beds: 3 }).expect(201)
    ).body.id as string;
    await post(`wards/${id}/beds`, A.admin, { count: 2 }).expect(201);
    const row = (await setup(A.admin)).wards.find((w) => w.id === id)!;
    expect(row.beds.map((b) => b.bedNo)).toEqual([1, 2, 3, 4, 5]);
    expect(row.gender).toBe('MALE_ONLY');
  });

  it('adds many rooms at once, all or none', async () => {
    const categoryId = await category(A, 'Private');
    const body = { prefix: 'P', from: 1, to: 15, categoryId, gender: 'ANYONE', beds: 1 };
    expect((await post('wards/bulk', A.admin, body).expect(201)).body.created).toBe(15);
    const rooms = (await setup(A.admin)).wards.filter((w) => w.categoryId === categoryId);
    expect(rooms.map((w) => w.name)).toEqual(Array.from({ length: 15 }, (_, i) => `P${i + 1}`));
    expect(rooms.every((w) => w.beds.length === 1)).toBe(true);
    // 16 to 20 are new, but 15 is taken: nothing is made
    const clash = await post('wards/bulk', A.admin, { ...body, from: 15, to: 20 }).expect(409);
    expect(clash.body.reason).toBe('NAME_USED');
    expect((await setup(A.admin)).wards.filter((w) => w.categoryId === categoryId)).toHaveLength(
      15,
    );
    for (const [bad, reason] of [
      [{ from: 5, to: 4 }, 'BEFORE_FROM'],
      [{ from: 1, to: 200 }, 'TOO_MANY'],
      [{ prefix: '  ' }, 'REQUIRED'],
      [{ beds: 0 }, 'OUT_OF_RANGE'],
    ] as const) {
      const res = await post('wards/bulk', A.admin, { ...body, ...bad }).expect(400);
      expect(res.body.reason).toBe(reason);
    }
  });

  it('removes only what never had a patient; with a patient it can only be made inactive', async () => {
    const categoryId = await category(A, 'Semi special');
    const wardId = (
      await ward(A, { name: 'Ward S', categoryId, gender: 'ANYONE', beds: 2 }).expect(201)
    ).body.id as string;
    const beds = (await setup(A.admin)).wards.find((w) => w.id === wardId)!.beds;
    expect((await post(`categories/${categoryId}/remove`, A.admin).expect(409)).body.reason).toBe(
      'CATEGORY_HAS_WARDS',
    );

    const had = jest.spyOn(app.get(IpdOccupancy), 'hasHadPatient').mockResolvedValue(true);
    for (const path of [
      `beds/${beds[1]!.id}/remove`,
      `wards/${wardId}/remove`,
      `categories/${categoryId}/remove`,
    ]) {
      expect((await post(path, A.admin).expect(409)).body.reason).toBe('HAS_HAD_PATIENT');
    }
    await put(`beds/${beds[1]!.id}`, A.admin, { active: false }).expect(200);
    had.mockRestore();

    await post(`beds/${beds[1]!.id}/remove`, A.admin).expect(200);
    expect((await post(`beds/${beds[0]!.id}/remove`, A.admin).expect(409)).body.reason).toBe(
      'LAST_BED',
    );
    await post(`wards/${wardId}/remove`, A.admin).expect(200);
    await post(`categories/${categoryId}/remove`, A.admin).expect(200);
    const after = await setup(A.admin);
    expect(after.wards.some((w) => w.id === wardId)).toBe(false);
    expect(after.categories.some((c) => c.id === categoryId)).toBe(false);
    // nothing was deleted, and the name is free again
    expect(await owner.ipdBed.count({ where: { wardId } })).toBe(2);
    await category(A, 'Semi special');
  });

  it('cannot deactivate or re-type a bed or ward that someone is in', async () => {
    const categoryId = await category(A, 'Held');
    const wardId = (
      await ward(A, { name: 'Ward H', categoryId, gender: 'ANYONE', beds: 1 }).expect(201)
    ).body.id as string;
    const inside = jest.spyOn(app.get(IpdOccupancy), 'currentGenders').mockResolvedValue(['F']);
    expect((await put(`wards/${wardId}`, A.admin, { active: false }).expect(409)).body.reason).toBe(
      'BED_OCCUPIED',
    );
    expect(
      (await put(`wards/${wardId}`, A.admin, { gender: 'MALE_ONLY' }).expect(409)).body.reason,
    ).toBe('GENDER_IN_USE');
    await put(`wards/${wardId}`, A.admin, { gender: 'FEMALE_ONLY' }).expect(200);
    inside.mockRestore();
  });

  it('an inactive category takes no new ward; an inactive ward or bed is off the board', async () => {
    const categoryId = await category(A, 'Old');
    const wardId = (
      await ward(A, { name: 'Ward O', categoryId, gender: 'ANYONE', beds: 2 }).expect(201)
    ).body.id as string;
    await put(`categories/${categoryId}`, A.admin, { active: false }).expect(200);
    const refused = await ward(A, {
      name: 'Ward O2',
      categoryId,
      gender: 'ANYONE',
      beds: 1,
    }).expect(409);
    expect(refused.body.reason).toBe('CATEGORY_INACTIVE');
    const onBoard = async () =>
      (await get('bed-board', A.desk).expect(200)).body.wards.find(
        (w: { id: string }) => w.id === wardId,
      ) as { beds: { status: string }[]; categoryName: string } | undefined;
    expect((await onBoard())!.beds).toHaveLength(2);
    expect((await onBoard())!.beds[0]!.status).toBe('AVAILABLE');
    await put(`wards/${wardId}`, A.admin, { active: false }).expect(200);
    expect(await onBoard()).toBeUndefined();
  });

  // ------------------------------------------------------------------ amounts

  it('keeps the Inpatient amounts of a branch in paise', async () => {
    const amounts = {
      nursingChargePaise: 50_000,
      dutyDoctorChargePaise: 30_000,
      depositIpdPaise: 500_000,
      depositSurgeryPaise: 2_000_000,
      billAlertPaise: 2_500_000,
    };
    expect((await setup(A.admin)).settings.depositIpdPaise).toBe(0);
    await put('settings', A.admin, amounts).expect(200);
    expect((await setup(A.admin)).settings).toEqual(amounts);
    await put('settings', A.admin, { ...amounts, billAlertPaise: -1 }).expect(400);
    await put('settings', A.admin, { nursingChargePaise: 1 }).expect(400);
  });

  // ------------------------------------------------------------------ isolation

  it('one branch never sees or changes another branch', async () => {
    const categoryId = await category(A, 'East only', 1, A.east);
    const wardId = (
      await ward(A, { name: 'East ward', categoryId, gender: 'ANYONE', beds: 1 }, A.east).expect(
        201,
      )
    ).body.id as string;
    const main = await setup(A.admin);
    expect(main.wards.some((w) => w.id === wardId)).toBe(false);
    expect(main.categories.some((c) => c.id === categoryId)).toBe(false);
    await put(`wards/${wardId}`, A.admin, { active: false }).expect(404);
    await put(`categories/${categoryId}`, A.admin, { active: false }).expect(404);
    await ward(A, { name: 'Cross', categoryId, gender: 'ANYONE', beds: 1 }).expect(404);
    // the same name is free in the other branch
    await category(A, 'East only');
    // the database refuses a ward in one branch under a category of another
    await expect(
      owner.ipdWard.create({
        data: { tenantId: A.h.tenant, branchId: A.h.main, categoryId, name: 'Forged' },
      }),
    ).rejects.toThrow(/Foreign key/i);
  });

  it('one hospital never sees or changes another hospital', async () => {
    const categoryId = await category(B, 'B general');
    const wardId = (
      await ward(B, { name: 'B ward', categoryId, gender: 'ANYONE', beds: 1 }).expect(201)
    ).body.id as string;
    const bedId = (await setup(B.admin)).wards.find((w) => w.id === wardId)!.beds[0]!.id;
    expect((await setup(A.admin)).wards.some((w) => w.id === wardId)).toBe(false);
    await put(`wards/${wardId}`, A.admin, { name: 'Taken over' }).expect(404);
    await put(`beds/${bedId}`, A.admin, { active: false }).expect(404);
    await post(`wards/${wardId}/beds`, A.admin, { count: 1 }).expect(404);
    await post(`categories/${categoryId}/rates`, A.admin, {
      ratePaise: 1,
      effectiveFrom: '2026-12-01',
    }).expect(404);
  });

  it('HQ and the patient logins have no access to any IPD table, and the app login cannot delete', async () => {
    const client = createPgClient('owner');
    await client.connect();
    try {
      const tables = await client.query<{ relname: string }>(
        `SELECT relname FROM pg_class WHERE relkind = 'r' AND relname LIKE 'ipd\\_%' ORDER BY 1`,
      );
      expect(tables.rows.length).toBeGreaterThanOrEqual(5);
      for (const { relname } of tables.rows) {
        for (const role of ['hospigo_hq', 'hospigo_patient']) {
          const any = await client.query<{ ok: boolean }>(
            `SELECT has_table_privilege($1, $2, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS ok`,
            [role, relname],
          );
          expect([relname, role, any.rows[0]!.ok]).toEqual([relname, role, false]);
        }
        const del = await client.query<{ ok: boolean }>(
          `SELECT has_table_privilege('hospigo_app', $1, 'DELETE') AS ok`,
          [relname],
        );
        expect([relname, del.rows[0]!.ok]).toEqual([relname, false]);
      }
    } finally {
      await client.end();
    }
  });

  it('writes an activity line for a setup change, without any typed text', async () => {
    const rows = await owner.auditLog.findMany({
      // changes only: opening the bed board is logged as a read
      where: {
        tenantId: A.h.tenant,
        action: { startsWith: 'IPD_' },
        NOT: { action: { endsWith: '_VIEW' } },
      },
    });
    expect(new Set(rows.map((r) => r.action))).toEqual(
      new Set([
        'IPD_CATEGORY_CREATE',
        'IPD_CATEGORY_UPDATE',
        'IPD_RATE_CREATE',
        'IPD_WARD_CREATE',
        'IPD_WARD_BULK_CREATE',
        'IPD_WARD_UPDATE',
        'IPD_BED_CREATE',
        'IPD_BED_UPDATE',
        'IPD_SETTINGS_UPDATE',
      ]),
    );
    expect(JSON.stringify(rows.map((r) => r.metadata))).not.toContain('Special');
  });
});
