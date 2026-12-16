import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma, createPgClient, withTenant } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { suggestModality } from './test-categories.config';

prepareTestEnv();

type Cast = {
  h: KitHospital;
  admin: string;
  recv: string;
  nobody: string;
  ids: Record<string, string>;
};
type Row = {
  id: string;
  code: string;
  name: string;
  active: boolean;
  category: string;
  modality: string | null;
};

const TESTS: Array<[string, string]> = [
  ['CBC', 'Complete blood count'],
  ['XRC', 'X-Ray Chest PA view'],
  ['USGA', 'USG Abdomen and pelvis'],
  ['CTB', 'CT Brain plain'],
  ['LIP', 'Lipid profile'],
];

describe('Test category and modality (HTTP and database, hospigo_test)', () => {
  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let A: Cast;
  let B: Cast;

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function seed(
    label: string,
    kit: ReturnType<typeof createKit>,
    extra: Array<[string, string]> = [],
  ) {
    const h = await kit.hospital(label);
    const cast = await kit.cast(h);
    const recv = await kit.person(h, 'recv', [h.main], {
      permissions: ['opd.visits.read', 'opd.masters.read'],
      scope: 'BRANCH',
    });
    const ids: Record<string, string> = {};
    for (const [code, name] of [...TESTS, ...extra]) {
      const row = await owner.chargeItem.create({
        data: { tenantId: h.tenant, code, name, kind: 'INVESTIGATION' },
      });
      ids[code] = row.id;
    }
    const reg = await owner.chargeItem.create({
      data: { tenantId: h.tenant, code: 'REG', name: 'Registration', kind: 'REGISTRATION' },
    });
    ids.REG = reg.id;
    return { h, admin: cast.admin, recv: recv.token(h.main), nobody: cast.nobody, ids } as Cast;
  }

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    const kit = createKit(owner, booted.tokens);
    A = await seed('A', kit);
    B = await seed('B', kit, [['MRIS', 'MRI Spine']]);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const list = async (c: Cast, query = '') =>
    (await http().get(`/settings/tests${query}`).set(auth(c.admin)).expect(200)).body as {
      items: Row[];
      total: number;
      categories: string[];
      modalities: string[];
    };
  const put = (c: Cast, id: string, body: unknown) =>
    http()
      .put(`/settings/tests/${id}`)
      .set(auth(c.admin))
      .send(body as object);
  const categoryAudits = (tenantId: string) =>
    owner.auditLog.findMany({
      where: { tenantId, action: 'CHARGE_ITEM_CATEGORY_CHANGE' },
      orderBy: { createdAt: 'asc' },
    });

  describe('the database', () => {
    it('every existing and every new test is LAB with no modality', async () => {
      const rows = await owner.chargeItem.findMany({ where: { tenantId: A.h.tenant } });
      expect(rows.length).toBe(TESTS.length + 1);
      expect(rows.every((r) => r.category === 'LAB' && r.modality === null)).toBe(true);
    });

    it('refuses RADIOLOGY without a modality, LAB with one, and RADIOLOGY on a non-test', async () => {
      await expect(
        owner.chargeItem.update({ where: { id: A.ids.CBC! }, data: { category: 'RADIOLOGY' } }),
      ).rejects.toThrow(/charge_items_modality_chk/);
      await expect(
        owner.chargeItem.update({ where: { id: A.ids.CBC! }, data: { modality: 'XRAY' } }),
      ).rejects.toThrow(/charge_items_modality_chk/);
      await expect(
        owner.chargeItem.update({
          where: { id: A.ids.REG! },
          data: { category: 'RADIOLOGY', modality: 'XRAY' },
        }),
      ).rejects.toThrow(/charge_items_radiology_is_test_chk/);
    });
  });

  describe('privileges and RLS', () => {
    it('the app role reads and writes the new columns; HQ, patient and security roles have none', async () => {
      const owned = createPgClient('owner');
      await owned.connect();
      try {
        const can = async (role: string, priv: string, col: string) =>
          (
            await owned.query<{ ok: boolean }>(
              'SELECT has_column_privilege($1, $2, $3, $4) AS ok',
              [role, 'charge_items', col, priv],
            )
          ).rows[0]!.ok;
        for (const col of ['category', 'modality']) {
          for (const priv of ['SELECT', 'INSERT', 'UPDATE']) {
            expect(await can('hospigo_app', priv, col)).toBe(true);
          }
          for (const role of ['hospigo_hq', 'hospigo_patient', 'hospigo_security']) {
            for (const priv of ['SELECT', 'INSERT', 'UPDATE']) {
              expect(await can(role, priv, col)).toBe(false);
            }
          }
          // nobody may delete (the table never had DELETE for the app role)
          expect(await can('hospigo_app', 'REFERENCES', col)).toBe(false);
        }
      } finally {
        await owned.end();
      }
    });

    it('a tenant sees only its own tests through the app role; none without a tenant', async () => {
      const app1 = createPgClient('app');
      await app1.connect();
      try {
        await withTenant(app1, A.h.tenant, async () => {
          const r = await app1.query('SELECT DISTINCT tenant_id FROM charge_items');
          expect(r.rows.map((x) => x.tenant_id)).toEqual([A.h.tenant]);
        });
        await withTenant(app1, null, async () => {
          const r = await app1.query('SELECT 1 FROM charge_items');
          expect(r.rowCount).toBe(0);
        });
      } finally {
        await app1.end();
      }
    });
  });

  describe('list', () => {
    it('lists the tests with category LAB, with the allowed categories and modalities', async () => {
      const body = await list(A);
      expect(body.total).toBe(TESTS.length);
      expect(body.items.every((r) => r.category === 'LAB' && r.modality === null)).toBe(true);
      expect(body.categories).toEqual(['LAB', 'RADIOLOGY']);
      expect(body.modalities).toEqual([
        'XRAY',
        'USG',
        'CT',
        'MRI',
        'MAMMOGRAPHY',
        'DEXA',
        'FLUOROSCOPY',
        'OTHER',
      ]);
      // the registration fee is not a test
      expect(body.items.find((r) => r.code === 'REG')).toBeUndefined();
    });

    it('filters by category, searches by name or code, pages, and refuses a bad category', async () => {
      expect((await list(A, '?category=RADIOLOGY')).total).toBe(0);
      expect((await list(A, '?category=LAB')).total).toBe(TESTS.length);
      expect((await list(A, '?q=lipid')).items.map((r) => r.code)).toEqual(['LIP']);
      expect((await list(A, '?q=usga')).items.map((r) => r.code)).toEqual(['USGA']);
      const page = await list(A, '?pageSize=2&page=2');
      expect(page.items).toHaveLength(2);
      expect(page.total).toBe(TESTS.length);
      const bad = await http()
        .get('/settings/tests?category=SURGERY')
        .set(auth(A.admin))
        .expect(400);
      expect(bad.body.field).toBe('category');
    });

    it('is never mixed with another hospital and needs the masters-write permission', async () => {
      expect((await list(B)).items.some((r) => r.code === 'MRIS')).toBe(true);
      expect((await list(A)).items.some((r) => r.code === 'MRIS')).toBe(false);
      await http().get('/settings/tests').set(auth(A.recv)).expect(403);
      await http().get('/settings/tests').set(auth(A.nobody)).expect(403);
      await http().get('/settings/tests').expect(401);
    });
  });

  describe('change one test', () => {
    it('RADIOLOGY needs a modality from the API list; LAB takes none', async () => {
      const id = A.ids.XRC!;
      const noMod = await put(A, id, { category: 'RADIOLOGY' }).expect(400);
      expect(noMod.body).toMatchObject({ field: 'modality', reason: 'MODALITY_REQUIRED' });
      const badMod = await put(A, id, { category: 'RADIOLOGY', modality: 'PET' }).expect(400);
      expect(badMod.body).toMatchObject({ field: 'modality', reason: 'MODALITY_INVALID' });
      const labMod = await put(A, id, { category: 'LAB', modality: 'XRAY' }).expect(400);
      expect(labMod.body).toMatchObject({
        field: 'modality',
        reason: 'MODALITY_ONLY_FOR_RADIOLOGY',
      });
      const badCat = await put(A, id, { category: 'SURGERY' }).expect(400);
      expect(badCat.body.field).toBe('category');
      await put(A, id, {}).expect(400);
      await put(A, id, { category: 'LAB', price: 5 }).expect(400);
      expect((await list(A, '?category=RADIOLOGY')).total).toBe(0);
    });

    it('moves a test to RADIOLOGY, changes the modality, and moves it back (modality cleared)', async () => {
      const id = A.ids.CBC!;
      const moved = await put(A, id, { category: 'RADIOLOGY', modality: 'xray' }).expect(200);
      expect(moved.body).toMatchObject({ id, category: 'RADIOLOGY', modality: 'XRAY' });
      const mod = await put(A, id, { modality: 'OTHER' }).expect(200);
      expect(mod.body).toMatchObject({ category: 'RADIOLOGY', modality: 'OTHER' });
      expect((await list(A, '?category=RADIOLOGY')).items.map((r) => r.code)).toEqual(['CBC']);
      const back = await put(A, id, { category: 'LAB' }).expect(200);
      expect(back.body).toMatchObject({ category: 'LAB', modality: null });
    });

    it('an unchanged request changes nothing and writes no audit row', async () => {
      const before = (await categoryAudits(A.h.tenant)).length;
      await put(A, A.ids.LIP!, { category: 'LAB' }).expect(200);
      expect((await categoryAudits(A.h.tenant)).length).toBe(before);
    });

    it('the audit keeps the field NAMES, never the values', async () => {
      const rows = await categoryAudits(A.h.tenant);
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) {
        expect(r.entityType).toBe('charge_items');
        const text = JSON.stringify(r.metadata);
        expect(text).not.toMatch(/RADIOLOGY|XRAY|OTHER|LAB/);
        expect(
          (r.metadata as { changed: string[] }).changed.every((f) =>
            ['category', 'modality'].includes(f),
          ),
        ).toBe(true);
      }
    });

    it('another hospital, a registration fee and a made-up id are 404; no permission is 403', async () => {
      await put(A, B.ids.CBC!, { category: 'LAB' }).expect(404);
      await put(A, A.ids.REG!, { category: 'LAB' }).expect(404);
      await put(A, 'nope-nope', { category: 'LAB' }).expect(404);
      await http()
        .put(`/settings/tests/${A.ids.CBC}`)
        .set(auth(A.recv))
        .send({ category: 'LAB' })
        .expect(403);
      expect(
        (await owner.chargeItem.findUniqueOrThrow({ where: { id: B.ids.CBC! } })).category,
      ).toBe('LAB');
    });

    it('two changes at the same moment end in one valid state', async () => {
      const id = A.ids.LIP!;
      await Promise.all([
        put(A, id, { category: 'RADIOLOGY', modality: 'CT' }),
        put(A, id, { category: 'RADIOLOGY', modality: 'MRI' }),
      ]);
      const row = await owner.chargeItem.findUniqueOrThrow({ where: { id } });
      expect(row.category).toBe('RADIOLOGY');
      expect(['CT', 'MRI']).toContain(row.modality);
      await put(A, id, { category: 'LAB' }).expect(200);
    });
  });

  describe('suggestion list', () => {
    it('the name patterns find scans and leave lab tests alone', () => {
      expect(suggestModality('X-Ray Chest PA view')).toBe('XRAY');
      expect(suggestModality('xray knee')).toBe('XRAY');
      expect(suggestModality('USG Abdomen')).toBe('USG');
      expect(suggestModality('Ultrasound neck')).toBe('USG');
      expect(suggestModality('CT Brain')).toBe('CT');
      expect(suggestModality('MRI Spine')).toBe('MRI');
      for (const lab of ['Complete blood count', 'Direct bilirubin', 'Lipid profile', 'Act time']) {
        expect(suggestModality(lab)).toBeNull();
      }
    });

    it('is read only and lists only lab tests that look like scans', async () => {
      const res = await http()
        .get('/settings/tests/radiology-suggestions')
        .set(auth(A.admin))
        .expect(200);
      const items = res.body.items as Array<Row & { suggestedModality: string }>;
      expect(items.map((i) => i.code).sort()).toEqual(['CTB', 'USGA', 'XRC']);
      expect(items.find((i) => i.code === 'XRC')!.suggestedModality).toBe('XRAY');
      expect((await list(A, '?category=RADIOLOGY')).total).toBe(0);
      await http().get('/settings/tests/radiology-suggestions').set(auth(A.recv)).expect(403);
    });

    it('moves ONLY the ticked tests, each with the modality its name suggests', async () => {
      const before = (await categoryAudits(A.h.tenant)).length;
      const res = await http()
        .post('/settings/tests/radiology-suggestions/confirm')
        .set(auth(A.admin))
        .send({ ids: [A.ids.XRC, A.ids.CTB] })
        .expect(200);
      expect(res.body).toEqual({ moved: 2 });
      const radiology = (await list(A, '?category=RADIOLOGY')).items;
      expect(radiology.map((r) => [r.code, r.modality]).sort()).toEqual([
        ['CTB', 'CT'],
        ['XRC', 'XRAY'],
      ]);
      expect(
        (await owner.chargeItem.findUniqueOrThrow({ where: { id: A.ids.USGA! } })).category,
      ).toBe('LAB');
      expect((await categoryAudits(A.h.tenant)).length).toBe(before + 2);
      // what is moved leaves the suggestion list
      const left = await http()
        .get('/settings/tests/radiology-suggestions')
        .set(auth(A.admin))
        .expect(200);
      expect((left.body.items as Row[]).map((i) => i.code)).toEqual(['USGA']);
    });

    it('is all or nothing: a test that is not suggested, already moved or foreign refuses the whole request', async () => {
      const confirm = (ids: unknown) =>
        http()
          .post('/settings/tests/radiology-suggestions/confirm')
          .set(auth(A.admin))
          .send({ ids });
      for (const ids of [
        [A.ids.USGA, A.ids.LIP], // lipid does not look like a scan
        [A.ids.USGA, A.ids.XRC], // X-ray was moved above
        [A.ids.USGA, B.ids.MRIS], // another hospital's test
        [A.ids.USGA, 'nope-nope'],
      ]) {
        const res = await confirm(ids).expect(409);
        expect(res.body.reason).toBe('NOT_SUGGESTED');
      }
      expect(
        (await owner.chargeItem.findUniqueOrThrow({ where: { id: A.ids.USGA! } })).category,
      ).toBe('LAB');
      expect(
        (await owner.chargeItem.findUniqueOrThrow({ where: { id: B.ids.MRIS! } })).category,
      ).toBe('LAB');
      await confirm([]).expect(400);
      await confirm('x').expect(400);
      await confirm(['bad id!']).expect(400);
      await http()
        .post('/settings/tests/radiology-suggestions/confirm')
        .set(auth(A.admin))
        .send({ ids: [A.ids.USGA], category: 'LAB' })
        .expect(400);
      await http()
        .post('/settings/tests/radiology-suggestions/confirm')
        .set(auth(A.recv))
        .send({ ids: [A.ids.USGA] })
        .expect(403);
    });
  });
});
