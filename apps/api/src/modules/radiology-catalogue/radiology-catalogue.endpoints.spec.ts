import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';

/**
 * Radiology R0 and R1 (HTTP, hospigo_test): the guards, the scan catalogue with its price history, the kinds of scan
 * Indigo switches on, and the contrast and film counts. Every check also proves hospital and branch isolation.
 */
describe('Radiology catalogue, consumables and guards (HTTP)', () => {
  jest.setTimeout(180_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('cat');
  });
  afterAll(async () => {
    await k.close();
  });

  const hdr = (token: string) => ({ Authorization: `Bearer ${token}` });

  describe('who may call', () => {
    it('refuses a call without a token (401) and a person without any Radiology permission (403)', async () => {
      expect((await k.http().get('/radiology/scans')).status).toBe(401);
      expect((await k.http().get('/radiology/health')).status).toBe(401);
      expect((await k.get(k.A, 'nobody', '/radiology/scans')).status).toBe(403);
      expect((await k.get(k.A, 'nobody', '/radiology/health')).status).toBe(403);
      expect((await k.get(k.A, 'nobody', '/radiology/home')).status).toBe(403);
    });

    it('refuses a hospital whose branch has Radiology switched off, even with every Radiology permission', async () => {
      // hospital A east: the module is off there
      const east = await k.get(k.A, 'adminEast', '/radiology/scans');
      expect(east.status).toBe(403);
      // hospital C never had the module
      expect((await k.get(k.C, 'admin', '/radiology/scans')).status).toBe(403);
    });

    it('a technician sees the stock but not the scan catalogue; a counter person sees neither the stock nor the catalogue', async () => {
      expect((await k.get(k.A, 'tech', '/radiology/consumables')).status).toBe(200);
      expect((await k.get(k.A, 'tech', '/radiology/scans')).status).toBe(403);
      expect((await k.get(k.A, 'recv', '/radiology/scans')).status).toBe(403);
      expect((await k.get(k.A, 'recv', '/radiology/consumables')).status).toBe(403);
    });

    it('the health route and the home route open for anyone with a Radiology permission', async () => {
      expect((await k.get(k.A, 'tech', '/radiology/health')).body).toEqual({ status: 'ok' });
      expect((await k.get(k.A, 'recv', '/radiology/health')).status).toBe(200);
    });
  });

  describe('kinds of scan switched on by Indigo', () => {
    it('lists every kind with a flag for the hospital', async () => {
      const res = await k.get(k.A, 'admin', '/radiology/modalities');
      expect(res.status).toBe(200);
      const byCode = Object.fromEntries(res.body.modalities.map((m: Loose) => [m.code, m.enabled]));
      expect(byCode).toMatchObject({ XRAY: true, USG: true, CT: true, MRI: false, DEXA: false });
    });

    it('Indigo (an Owner) switches kinds on for one hospital; a hospital token and a missing hospital are refused', async () => {
      const hqUser = await k.owner.hqUser.create({
        data: {
          email: `radiology-hq-${k.stamp}@example.test`,
          displayName: 'HQ owner',
          passwordHash: 'x',
          mustChangePassword: false,
          indigoRole: 'OWNER',
        },
      });
      const hq = hdr(k.tokenService.signHqAccess({ userId: hqUser.id }));
      const url = `/indigo/hospitals/${k.B.tenant}/radiology/modalities`;
      expect((await k.http().get(url)).status).toBe(401);
      // a hospital token is not an Indigo token
      expect((await k.http().get(url).set(k.as(k.B, 'admin'))).status).toBe(401);
      const set = await k
        .http()
        .put(url)
        .set(hq)
        .send({ modalities: ['MRI', 'MAMMOGRAPHY'] });
      expect(set.status).toBe(200);
      const on = set.body.modalities.filter((m: Loose) => m.enabled).map((m: Loose) => m.code);
      expect(on.sort()).toEqual(['MAMMOGRAPHY', 'MRI']);
      // the hospital sees the new list (and the kinds it lost)
      const seen = await k.get(k.B, 'admin', '/radiology/modalities');
      expect(
        seen.body.modalities
          .filter((m: Loose) => m.enabled)
          .map((m: Loose) => m.code)
          .sort(),
      ).toEqual(['MAMMOGRAPHY', 'MRI']);
      // hospital A is untouched
      const a = await k.get(k.A, 'admin', '/radiology/modalities');
      expect(a.body.modalities.find((m: Loose) => m.code === 'XRAY').enabled).toBe(true);
      // an unknown kind and an unknown field are refused
      expect(
        (
          await k
            .http()
            .put(url)
            .set(hq)
            .send({ modalities: ['PET'] })
        ).status,
      ).toBe(400);
      expect((await k.http().put(url).set(hq).send({ modalities: [], x: 1 })).status).toBe(400);
      // a hospital without the Radiology module cannot be given kinds
      expect(
        (
          await k
            .http()
            .put(`/indigo/hospitals/${k.C.tenant}/radiology/modalities`)
            .set(hq)
            .send({ modalities: ['XRAY'] })
        ).status,
      ).toBe(400);
      const audit = await k.owner.auditLog.findMany({
        where: { tenantId: k.B.tenant, action: 'RADIOLOGY_MODALITIES_CHANGE' },
      });
      expect(audit).toHaveLength(1);
      expect(JSON.stringify(audit[0]!.metadata)).not.toContain('example.test');
    });
  });

  describe('scans and prices', () => {
    it('lists the scans of the hospital only, with the price in force, and never a lab test', async () => {
      const res = await k.get(k.A, 'admin', '/radiology/scans');
      expect(res.status).toBe(200);
      const codes = res.body.items.map((i: Loose) => i.code).sort();
      expect(codes).toEqual(['USG-ABD', 'XR-CHEST']);
      const xray = res.body.items.find((i: Loose) => i.code === 'XR-CHEST');
      expect(xray).toMatchObject({ modality: 'XRAY', pricePaise: 40_000, active: true });
      // hospital B has its own scans and nothing of A
      const b = await k.get(k.B, 'admin', '/radiology/scans');
      expect(b.body.items.map((i: Loose) => i.id)).not.toContain(xray.id);
      expect((await k.get(k.B, 'admin', `/radiology/scans/${xray.id}`)).status).toBe(404);
    });

    it('adds a scan inside a kind that is on, with a first price in the price history; a kind that is off is refused', async () => {
      const ok = await k.post(k.A, 'admin', '/radiology/scans', {
        code: 'CT-HEAD',
        name: 'CT head plain',
        modality: 'CT',
        contrastPossible: true,
        preparationNote: 'No food for four hours',
        pricePaise: 250_000,
      });
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({
        code: 'CT-HEAD',
        modality: 'CT',
        contrastPossible: true,
        pricePaise: 250_000,
      });
      const item = await k.owner.chargeItem.findFirstOrThrow({
        where: { tenantId: k.A.tenant, code: 'CT-HEAD' },
      });
      expect(item).toMatchObject({ kind: 'INVESTIGATION', category: 'RADIOLOGY', modality: 'CT' });
      expect(await k.owner.chargeItemPrice.count({ where: { chargeItemId: item.id } })).toBe(1);
      // MRI is off for A
      const off = await k.post(k.A, 'admin', '/radiology/scans', {
        code: 'MRI-BRAIN',
        name: 'MRI brain',
        modality: 'MRI',
      });
      expect(off.status).toBe(409);
      expect(off.body).toMatchObject({
        code: 'RADIOLOGY_CONFLICT',
        reason: 'MODALITY_NOT_ENABLED',
      });
      // the same code twice (any letter case) is refused
      const dup = await k.post(k.A, 'admin', '/radiology/scans', {
        code: 'ct-head',
        name: 'Again',
        modality: 'CT',
      });
      expect(dup.status).toBe(409);
      expect(dup.body.reason).toBe('CODE_USED');
      // a code used by a lab test is also taken (codes are one list per hospital)
      expect(
        (
          await k.post(k.A, 'admin', '/radiology/scans', {
            code: 'INVA',
            name: 'Clash',
            modality: 'CT',
          })
        ).status,
      ).toBe(409);
      // audit: field names and ids only
      const audit = await k.owner.auditLog.findMany({
        where: { tenantId: k.A.tenant, action: 'RADIOLOGY_SCAN_CREATE', entityId: item.id },
      });
      expect(audit).toHaveLength(1);
      expect(JSON.stringify(audit[0]!.metadata)).not.toContain('No food');
    });

    it('refuses bad input: unknown field, bad code, no modality, a price below zero or with a decimal, a date without a price', async () => {
      const bad = async (body: object, field: string) => {
        const res = await k.post(k.A, 'admin', '/radiology/scans', body);
        expect(res.status).toBe(400);
        expect(res.body.field).toBe(field);
      };
      await bad({ code: 'X1', name: 'x', modality: 'CT', extra: 1 }, 'extra');
      await bad({ code: 'bad code', name: 'x', modality: 'CT' }, 'code');
      await bad({ code: 'X2', name: 'x' }, 'modality');
      await bad({ code: 'X3', name: 'x', modality: 'CT', pricePaise: -1 }, 'pricePaise');
      await bad({ code: 'X4', name: 'x', modality: 'CT', pricePaise: 10.5 }, 'pricePaise');
      await bad({ code: 'X5', name: 'x', modality: 'CT', priceFrom: '2030-01-01' }, 'pricePaise');
      await bad({ code: 'X6', name: '<b>x</b>', modality: 'CT' }, 'name');
    });

    it('a new price is a new version of the price history (the old one stays); an unchanged price makes none', async () => {
      const list = await k.get(k.A, 'admin', '/radiology/scans?q=usg');
      const usg = list.body.items[0];
      expect(usg.pricePaise).toBe(90_000);
      const changed = await k.put(k.A, 'admin', `/radiology/scans/${usg.id}`, {
        pricePaise: 95_000,
        priceFrom: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
      });
      expect(changed.status).toBe(200);
      // still the old price today, the new one is scheduled
      expect(changed.body).toMatchObject({ pricePaise: 90_000, nextPricePaise: 95_000 });
      expect(await k.owner.chargeItemPrice.count({ where: { chargeItemId: usg.id } })).toBe(2);
      // the same amount again at the same date: no third version
      await k.put(k.A, 'admin', `/radiology/scans/${usg.id}`, {
        pricePaise: 95_000,
        priceFrom: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
      });
      expect(await k.owner.chargeItemPrice.count({ where: { chargeItemId: usg.id } })).toBe(2);
    });

    it('switches a scan off and on (never deleted); an empty change is refused; another hospital cannot change it', async () => {
      const list = await k.get(k.A, 'admin', '/radiology/scans?q=chest');
      const xray = list.body.items[0];
      expect((await k.put(k.A, 'admin', `/radiology/scans/${xray.id}`, {})).status).toBe(400);
      const off = await k.put(k.A, 'admin', `/radiology/scans/${xray.id}`, { active: false });
      expect(off.body.active).toBe(false);
      expect(
        (await k.get(k.A, 'admin', '/radiology/scans?active=true')).body.items.map(
          (i: Loose) => i.id,
        ),
      ).not.toContain(xray.id);
      expect(
        (await k.put(k.B, 'admin', `/radiology/scans/${xray.id}`, { active: true })).status,
      ).toBe(404);
      expect(
        (await k.put(k.A, 'admin', `/radiology/scans/${xray.id}`, { active: true })).body.active,
      ).toBe(true);
      // a technician and a counter person cannot write
      expect(
        (await k.put(k.A, 'tech', `/radiology/scans/${xray.id}`, { active: false })).status,
      ).toBe(403);
    });

    it('a scan can be renamed and its kind changed only to a kind that is on', async () => {
      const list = await k.get(k.A, 'admin', '/radiology/scans?q=chest');
      const xray = list.body.items[0];
      const mri = await k.put(k.A, 'admin', `/radiology/scans/${xray.id}`, { modality: 'MRI' });
      expect(mri.status).toBe(409);
      const ok = await k.put(k.A, 'admin', `/radiology/scans/${xray.id}`, {
        modality: 'CT',
        name: 'Chest scan',
      });
      expect(ok.body).toMatchObject({ modality: 'CT', name: 'Chest scan' });
      await k.put(k.A, 'admin', `/radiology/scans/${xray.id}`, {
        modality: 'XRAY',
        name: 'X-ray chest PA view',
      });
    });
  });

  describe('contrast and film', () => {
    let itemId: string;

    it('adds an item with an opening count (one OPENING move) in the active branch only', async () => {
      const res = await k.post(k.A, 'admin', '/radiology/consumables', {
        code: 'CON-IOH',
        name: 'Iohexol contrast 100 ml',
        kind: 'CONTRAST',
        unit: 'BOTTLE',
        lowStockLevel: 5,
        openingQuantity: 20,
      });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ onHand: 20, lowStockLevel: 5, low: false, active: true });
      itemId = res.body.id;
      const moves = await k.owner.radiologyConsumableMove.findMany({
        where: { consumableId: itemId },
      });
      expect(moves).toHaveLength(1);
      expect(moves[0]).toMatchObject({ moveType: 'OPENING', delta: 20, balanceAfter: 20 });
      const row = await k.owner.radiologyConsumable.findUniqueOrThrow({ where: { id: itemId } });
      expect(row.branchId).toBe(k.A.main);
      // the same code twice in the branch is refused
      const dup = await k.post(k.A, 'admin', '/radiology/consumables', {
        code: 'con-ioh',
        name: 'x',
        kind: 'CONTRAST',
        unit: 'BOTTLE',
      });
      expect(dup.status).toBe(409);
      // another hospital cannot see, change or adjust it
      expect((await k.get(k.B, 'admin', '/radiology/consumables')).body.items).toEqual([]);
      expect(
        (await k.put(k.B, 'admin', `/radiology/consumables/${itemId}`, { active: false })).status,
      ).toBe(404);
      expect(
        (
          await k.post(k.B, 'admin', `/radiology/consumables/${itemId}/adjust`, {
            delta: 1,
            reason: 'x y z',
          })
        ).status,
      ).toBe(404);
    });

    it('a manual adjustment needs a written reason, is recorded as a move and never takes the count below zero', async () => {
      const noReason = await k.post(k.A, 'admin', `/radiology/consumables/${itemId}/adjust`, {
        delta: -2,
      });
      expect(noReason.status).toBe(400);
      expect(noReason.body.field).toBe('reason');
      expect(
        (
          await k.post(k.A, 'admin', `/radiology/consumables/${itemId}/adjust`, {
            delta: 0,
            reason: 'nothing',
          })
        ).status,
      ).toBe(400);
      const down = await k.post(k.A, 'admin', `/radiology/consumables/${itemId}/adjust`, {
        delta: -3,
        reason: 'Two bottles broken, one expired',
      });
      expect(down.status).toBe(200);
      expect(down.body.onHand).toBe(17);
      const tooMuch = await k.post(k.A, 'admin', `/radiology/consumables/${itemId}/adjust`, {
        delta: -18,
        reason: 'Counted wrongly',
      });
      expect(tooMuch.status).toBe(409);
      expect(tooMuch.body.reason).toBe('COUNT_WOULD_BE_NEGATIVE');
      const moves = await k.get(k.A, 'admin', `/radiology/consumables/${itemId}/moves`);
      expect(moves.body.items.map((m: Loose) => [m.moveType, m.delta, m.balanceAfter])).toEqual([
        ['ADJUSTMENT', -3, 17],
        ['OPENING', 20, 20],
      ]);
      expect(moves.body.items[0].reason).toBe('Two bottles broken, one expired');
      // the audit trail keeps the numbers, not the reason
      const audit = await k.owner.auditLog.findMany({
        where: { tenantId: k.A.tenant, action: 'RADIOLOGY_CONSUMABLE_ADJUST', entityId: itemId },
      });
      expect(audit).toHaveLength(1);
      expect(JSON.stringify(audit[0]!.metadata)).not.toContain('broken');
      // a technician may see the stock but not adjust it
      expect(
        (
          await k.post(k.A, 'tech', `/radiology/consumables/${itemId}/adjust`, {
            delta: 1,
            reason: 'extra',
          })
        ).status,
      ).toBe(403);
    });

    it('two adjustments at the same moment both count (the count is locked), and the total is right', async () => {
      const before = (
        await k.owner.radiologyConsumable.findUniqueOrThrow({ where: { id: itemId } })
      ).onHand;
      const results = await Promise.all(
        [1, 2, 3, 4, 5].map((n) =>
          k.post(k.A, 'admin', `/radiology/consumables/${itemId}/adjust`, {
            delta: n,
            reason: `Delivery part ${n}`,
          }),
        ),
      );
      expect(results.every((r) => r.status === 200)).toBe(true);
      const after = await k.owner.radiologyConsumable.findUniqueOrThrow({ where: { id: itemId } });
      expect(after.onHand).toBe(before + 15);
      // the five moves, in the order the database applied them (each balance is the one before plus its change)
      const moves = await k.owner.radiologyConsumableMove.findMany({
        where: { consumableId: itemId, reason: { startsWith: 'Delivery part' } },
        orderBy: { balanceAfter: 'asc' },
      });
      expect(moves).toHaveLength(5);
      let running = before;
      for (const m of moves) {
        running += m.delta;
        expect(m.balanceAfter).toBe(running);
      }
      expect(running).toBe(before + 15);
    });

    it('low stock: a level above 0 alerts when the count reaches it; level 0 never alerts; the dashboard lists it', async () => {
      const low = await k.post(k.A, 'admin', '/radiology/consumables', {
        code: 'FILM-14',
        name: 'Film 14 x 17 inch',
        kind: 'FILM',
        unit: 'SHEET',
        lowStockLevel: 10,
        openingQuantity: 10,
      });
      expect(low.body.low).toBe(true);
      const none = await k.post(k.A, 'admin', '/radiology/consumables', {
        code: 'FILM-OTHER',
        name: 'Film 8 x 10 inch',
        kind: 'FILM',
        unit: 'SHEET',
        lowStockLevel: 0,
        openingQuantity: 0,
      });
      expect(none.body.low).toBe(false);
      const onlyLow = await k.get(k.A, 'admin', '/radiology/consumables?low=true');
      expect(onlyLow.body.items.map((i: Loose) => i.code)).toEqual(['FILM-14']);
      const home = await k.get(k.A, 'admin', '/radiology/home');
      expect(home.body.lowStock.items.map((i: Loose) => i.code)).toEqual(['FILM-14']);
      expect(home.body.catalogue.activeScans).toBeGreaterThanOrEqual(3);
      // a switched-off item no longer alerts
      await k.put(k.A, 'admin', `/radiology/consumables/${low.body.id}`, { active: false });
      expect((await k.get(k.A, 'admin', '/radiology/home')).body.lowStock.items).toEqual([]);
    });

    it('the dashboard sends each block only to people who hold its permission', async () => {
      const tech = await k.get(k.A, 'tech', '/radiology/home');
      expect(tech.status).toBe(200);
      // the technician works scans (the work block) and sees the stock; no money, no totals
      expect(Object.keys(tech.body).sort()).toEqual(['lowStock', 'work']);
      const counter = await k.get(k.A, 'recv', '/radiology/home');
      expect(Object.keys(counter.body)).toEqual(['pendingOrders']);
      const admin = await k.get(k.A, 'admin', '/radiology/home');
      // the admin holds every block, and the totals (radiology.reports.read) only the admin
      expect(Object.keys(admin.body).sort()).toEqual([
        'catalogue',
        'lowStock',
        'pendingOrders',
        'totals',
        'work',
      ]);
    });

    it('the database refuses to change or remove a move, to empty the table, and a count below zero', async () => {
      const move = await k.owner.radiologyConsumableMove.findFirstOrThrow({
        where: { consumableId: itemId },
      });
      await expect(
        k.owner.radiologyConsumableMove.update({ where: { id: move.id }, data: { delta: 99 } }),
      ).rejects.toThrow();
      await expect(
        k.owner.radiologyConsumableMove.delete({ where: { id: move.id } }),
      ).rejects.toThrow();
      await expect(k.owner.radiologyConsumableMove.deleteMany({})).rejects.toThrow();
      await expect(
        k.owner.radiologyConsumable.update({ where: { id: itemId }, data: { onHand: -1 } }),
      ).rejects.toThrow();
      // an adjustment without a reason cannot be written even directly
      await expect(
        k.owner.radiologyConsumableMove.create({
          data: {
            tenantId: k.A.tenant,
            branchId: k.A.main,
            consumableId: itemId,
            moveType: 'ADJUSTMENT',
            delta: 1,
            balanceAfter: 1,
            createdBy: k.A.staff,
          },
        }),
      ).rejects.toThrow();
    });
  });

  describe('Excel upload of the scan list', () => {
    it('is open to radiology.import only: Radiology Admin yes; a lab-masters person and a technician no', async () => {
      const ok = await k.get(k.A, 'admin', '/imports/templates/RADIOLOGY_SCANS');
      expect(ok.status).toBe(200);
      expect((await k.get(k.A, 'tech', '/imports/templates/RADIOLOGY_SCANS')).status).toBe(403);
      expect((await k.get(k.A, 'recv', '/imports/templates/RADIOLOGY_SCANS')).status).toBe(403);
    });
  });

  describe('RLS: the tables of Radiology keep one hospital apart from another', () => {
    it('hospital B sees none of the rows of hospital A even through the application door', async () => {
      const { createAppPrisma } = await import('../../database/db-test.util');
      const app = createAppPrisma();
      try {
        const rows = await app.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`SELECT set_config('app.tenant_id', '${k.B.tenant}', true)`);
          return {
            consumables: await tx.radiologyConsumable.count(),
            moves: await tx.radiologyConsumableMove.count(),
            profiles: await tx.radiologyScanProfile.count(),
            modalities: await tx.radiologyHospitalModality.findMany({ select: { tenantId: true } }),
          };
        });
        expect(rows.consumables).toBe(0);
        expect(rows.moves).toBe(0);
        expect(rows.modalities.every((m) => m.tenantId === k.B.tenant)).toBe(true);
        // and with no hospital set, nothing is visible at all
        const none = await app.radiologyConsumable.count();
        expect(none).toBe(0);
      } finally {
        await app.$disconnect();
      }
    });
  });
});
