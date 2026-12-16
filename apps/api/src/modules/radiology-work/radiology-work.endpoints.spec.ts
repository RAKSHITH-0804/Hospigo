import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';

/**
 * Radiology R4 (HTTP, hospigo_test): the technician's work list, the contrast consent before the scan, start and done,
 * and the contrast and film used (counts go down, never below zero, even with two scans at the same moment).
 */
describe('Radiology: technician work on a scan (HTTP)', () => {
  jest.setTimeout(240_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('work');
  });
  afterAll(async () => {
    await k.close();
  });

  const study = (id: string) => k.owner.radiologyStudy.findUniqueOrThrow({ where: { id } });
  const stock = async (id: string) =>
    (await k.owner.radiologyConsumable.findUniqueOrThrow({ where: { id } })).onHand;

  it('the work list shows paid scans oldest first, with the patient; done scans leave the default list', async () => {
    const a = await k.paidScans(k.A);
    const b = await k.paidScans(k.A, ['usg']);
    const res = await k.get(k.A, 'tech', '/radiology/studies?pageSize=100');
    expect(res.status).toBe(200);
    const ids = res.body.items.map((i: Loose) => i.id);
    expect(ids.indexOf(a.studyIds[0]!)).toBeLessThan(ids.indexOf(b.studyIds[0]!));
    const row = res.body.items.find((i: Loose) => i.id === a.studyIds[0]);
    expect(row).toMatchObject({
      code: 'XR-CHEST',
      modality: 'XRAY',
      status: 'BILLED',
      contrastPossible: false,
      consentRecorded: false,
    });
    expect(row.patient).toEqual(expect.objectContaining({ uhid: expect.any(String) }));
    expect(row.patient).not.toHaveProperty('phone');
    // no money on the technician's list
    expect(JSON.stringify(res.body)).not.toMatch(/paise|billNumber/i);

    expect(
      (await k.post(k.A, 'tech', `/radiology/studies/${a.studyIds[0]}/complete`, {})).status,
    ).toBe(200);
    const todo = await k.get(k.A, 'tech', '/radiology/studies?pageSize=100');
    expect(todo.body.items.some((i: Loose) => i.id === a.studyIds[0])).toBe(false);
    const finished = await k.get(k.A, 'tech', '/radiology/studies?status=DONE&pageSize=100');
    expect(finished.body.items.some((i: Loose) => i.id === a.studyIds[0])).toBe(true);
    const page = await k.get(
      k.A,
      'tech',
      '/radiology/studies?status=BILLED,IN_PROGRESS,DONE&pageSize=1&page=2',
    );
    expect(page.body.items).toHaveLength(1);
    expect(page.body.total).toBeGreaterThanOrEqual(2);
    expect((await k.get(k.A, 'tech', '/radiology/studies?status=NOPE')).status).toBe(400);
  });

  it('who may read the list: technician, radiologist and admin; not the counter, a person with no code, another branch', async () => {
    for (const who of ['tech', 'radiologist', 'admin']) {
      expect((await k.get(k.A, who, '/radiology/studies')).status).toBe(200);
    }
    for (const who of ['radCounter', 'nobody', 'adminEast']) {
      expect((await k.get(k.A, who, '/radiology/studies')).status).toBe(403);
    }
    expect((await k.http().get('/radiology/studies')).status).toBe(401);
  });

  it("another hospital never sees or touches this hospital's scans", async () => {
    const p = await k.paidScans(k.A);
    const id = p.studyIds[0]!;
    const list = await k.get(k.B, 'tech', '/radiology/studies?pageSize=100');
    expect(list.body.items.some((i: Loose) => i.id === id)).toBe(false);
    for (const action of ['start', 'complete', 'consent']) {
      const res = await k.post(
        k.B,
        'tech',
        `/radiology/studies/${id}/${action}`,
        action === 'start' ? { contrastUsed: false } : {},
      );
      expect(res.status).toBe(404);
    }
    expect((await k.get(k.B, 'tech', `/radiology/studies/${id}`)).status).toBe(404);
    expect((await study(id)).status).toBe('BILLED');
  });

  it('start: BILLED to IN_PROGRESS with the technician; starting again is refused; two starts at once, one wins', async () => {
    const p = await k.paidScans(k.A);
    const id = p.studyIds[0]!;
    const res = await k.post(k.A, 'tech', `/radiology/studies/${id}/start`, {
      contrastUsed: false,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'IN_PROGRESS', contrastUsed: false });
    expect((await study(id)).technicianId).toBe(k.A.users.tech);
    const again = await k.post(k.A, 'tech', `/radiology/studies/${id}/start`, {
      contrastUsed: false,
    });
    expect(again.status).toBe(409);
    expect(again.body.reason).toBe('STUDY_STATE');

    const q = await k.paidScans(k.A);
    const [x, y] = await Promise.all([
      k.post(k.A, 'tech', `/radiology/studies/${q.studyIds[0]}/start`, { contrastUsed: false }),
      k.post(k.A, 'tech', `/radiology/studies/${q.studyIds[0]}/start`, { contrastUsed: false }),
    ]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
  });

  it('start needs the answer about contrast and refuses unknown fields', async () => {
    const p = await k.paidScans(k.A);
    const id = p.studyIds[0]!;
    expect((await k.post(k.A, 'tech', `/radiology/studies/${id}/start`, {})).status).toBe(400);
    expect(
      (await k.post(k.A, 'tech', `/radiology/studies/${id}/start`, { contrastUsed: 'yes' })).status,
    ).toBe(400);
    expect(
      (
        await k.post(k.A, 'tech', `/radiology/studies/${id}/start`, {
          contrastUsed: false,
          status: 'DONE',
        })
      ).status,
    ).toBe(400);
    expect((await study(id)).status).toBe('BILLED');
  });

  it('only the technician code changes a scan: radiologist, counter, admin and a person with no code are refused', async () => {
    const p = await k.paidScans(k.A);
    const id = p.studyIds[0]!;
    for (const who of ['radiologist', 'radCounter', 'admin', 'nobody', 'adminEast']) {
      for (const action of ['consent', 'start', 'complete']) {
        const res = await k.post(k.A, who, `/radiology/studies/${id}/${action}`, {
          contrastUsed: false,
        });
        // the admin does hold scan.perform in real life (all codes); in this kit it has the set only
        expect(res.status).toBe(403);
      }
    }
    expect((await study(id)).status).toBe('BILLED');
  });

  describe('contrast consent comes first', () => {
    it('a contrast scan cannot start with contrast until the consent is recorded; then it can', async () => {
      const ct = await k.ctScan(k.A);
      const p = await k.paidItems(k.A, [ct]);
      const id = p.studyIds[0]!;
      expect(p.studies[0]).toMatchObject({ code: 'CT-ABD', modality: 'CT' });
      const before = await k.post(k.A, 'tech', `/radiology/studies/${id}/start`, {
        contrastUsed: true,
      });
      expect(before.status).toBe(409);
      expect(before.body.reason).toBe('CONSENT_REQUIRED');
      expect((await study(id)).status).toBe('BILLED');

      const consent = await k.post(k.A, 'tech', `/radiology/studies/${id}/consent`, {
        note: 'No known allergy, kidney function normal',
      });
      expect(consent.status).toBe(200);
      expect(consent.body).toMatchObject({ consentRecorded: true, replayed: false });
      const again = await k.post(k.A, 'tech', `/radiology/studies/${id}/consent`, {});
      expect(again.body.replayed).toBe(true);
      expect(await k.owner.radiologyContrastConsent.count({ where: { studyId: id } })).toBe(1);
      // the written note stays in the record, not in the audit trail
      const audits = await k.owner.auditLog.findMany({
        where: { tenantId: k.A.tenant, entityId: id, action: 'RADIOLOGY_CONSENT_RECORD' },
      });
      expect(audits).toHaveLength(1);
      expect(JSON.stringify(audits[0]!.metadata)).not.toMatch(/allergy|kidney/i);

      const started = await k.post(k.A, 'tech', `/radiology/studies/${id}/start`, {
        contrastUsed: true,
      });
      expect(started.status).toBe(200);
      expect(started.body).toMatchObject({
        status: 'IN_PROGRESS',
        contrastUsed: true,
        consentRecorded: true,
      });
    });

    it('consent on a scan that cannot use contrast is refused, and so is contrast on it', async () => {
      const p = await k.paidScans(k.A);
      const id = p.studyIds[0]!;
      const consent = await k.post(k.A, 'tech', `/radiology/studies/${id}/consent`, {});
      expect(consent.status).toBe(409);
      expect(consent.body.reason).toBe('CONTRAST_NOT_POSSIBLE');
      const start = await k.post(k.A, 'tech', `/radiology/studies/${id}/start`, {
        contrastUsed: true,
      });
      expect(start.status).toBe(409);
      expect(start.body.reason).toBe('CONTRAST_NOT_POSSIBLE');
    });

    it('the database itself refuses contrast without a consent row and contrast on a scan that cannot use it', async () => {
      const ct = await k.ctScan(k.A);
      const p = await k.paidItems(k.A, [ct]);
      await expect(
        k.owner.radiologyStudy.update({
          where: { id: p.studyIds[0]! },
          data: { status: 'IN_PROGRESS', contrastUsed: true, technicianId: k.A.users.tech },
        }),
      ).rejects.toThrow();
      const x = await k.paidScans(k.A);
      await expect(
        k.owner.radiologyStudy.update({
          where: { id: x.studyIds[0]! },
          data: { contrastUsed: true },
        }),
      ).rejects.toThrow();
    });

    it('a consent is never changed or deleted', async () => {
      const ct = await k.ctScan(k.A);
      const p = await k.paidItems(k.A, [ct]);
      await k.post(k.A, 'tech', `/radiology/studies/${p.studyIds[0]}/consent`, {});
      const row = await k.owner.radiologyContrastConsent.findFirstOrThrow({
        where: { studyId: p.studyIds[0]! },
      });
      await expect(
        k.owner.radiologyContrastConsent.update({
          where: { id: row.id },
          data: { screeningNote: 'edited' },
        }),
      ).rejects.toThrow();
      await expect(
        k.owner.radiologyContrastConsent.delete({ where: { id: row.id } }),
      ).rejects.toThrow();
    });
  });

  describe('done: contrast and film used', () => {
    it('reduces the counts, writes usage lines and stock moves, and alerts when a count gets low', async () => {
      const ct = await k.ctScan(k.A);
      const contrast = await k.newConsumable(k.A, { kind: 'CONTRAST', onHand: 5, low: 4 });
      const film = await k.newConsumable(k.A, { kind: 'FILM', onHand: 10 });
      const p = await k.paidItems(k.A, [ct]);
      const id = p.studyIds[0]!;
      await k.post(k.A, 'tech', `/radiology/studies/${id}/consent`, {});
      await k.post(k.A, 'tech', `/radiology/studies/${id}/start`, { contrastUsed: true });
      const res = await k.post(k.A, 'tech', `/radiology/studies/${id}/complete`, {
        usage: [
          { consumableId: contrast, quantity: 2 },
          { consumableId: film, quantity: 3 },
        ],
      });
      expect(res.status).toBe(200);
      expect(res.body.study).toMatchObject({ status: 'DONE', contrastUsed: true });
      expect(res.body.lowStock.map((l: Loose) => l.id)).toEqual([contrast]);
      expect(await stock(contrast)).toBe(3);
      expect(await stock(film)).toBe(7);
      const moves = await k.owner.radiologyConsumableMove.findMany({ where: { studyId: id } });
      expect(moves.map((m) => [m.moveType, m.delta]).sort()).toEqual([
        ['USAGE', -2],
        ['USAGE', -3],
      ]);
      const detail = await k.get(k.A, 'tech', `/radiology/studies/${id}`);
      expect(detail.body.usage.map((u: Loose) => [u.kind, u.quantity]).sort()).toEqual([
        ['CONTRAST', 2],
        ['FILM', 3],
      ]);
      const done = await study(id);
      expect(done.technicianId).toBe(k.A.users.tech);
      expect(done.doneAt).not.toBeNull();
    });

    it('a scan can be finished without a start (no contrast, no usage)', async () => {
      const p = await k.paidScans(k.A);
      const res = await k.post(k.A, 'tech', `/radiology/studies/${p.studyIds[0]}/complete`, {});
      expect(res.status).toBe(200);
      expect(res.body.study).toMatchObject({ status: 'DONE', contrastUsed: false });
      expect(res.body.lowStock).toEqual([]);
    });

    it('not enough stock refuses the whole step: the scan stays as it was and no count moves', async () => {
      const film = await k.newConsumable(k.A, { kind: 'FILM', onHand: 1 });
      const other = await k.newConsumable(k.A, { kind: 'FILM', onHand: 9 });
      const p = await k.paidScans(k.A);
      const id = p.studyIds[0]!;
      await k.post(k.A, 'tech', `/radiology/studies/${id}/start`, { contrastUsed: false });
      const res = await k.post(k.A, 'tech', `/radiology/studies/${id}/complete`, {
        usage: [
          { consumableId: other, quantity: 2 },
          { consumableId: film, quantity: 2 },
        ],
      });
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('NOT_ENOUGH_STOCK');
      expect((await study(id)).status).toBe('IN_PROGRESS');
      expect(await stock(film)).toBe(1);
      expect(await stock(other)).toBe(9);
      expect(await k.owner.radiologyStudyUsage.count({ where: { studyId: id } })).toBe(0);
    });

    it('two scans needing the last unit at the same moment: one wins, the count never goes below zero', async () => {
      const film = await k.newConsumable(k.A, { kind: 'FILM', onHand: 1 });
      const a = await k.paidScans(k.A);
      const b = await k.paidScans(k.A);
      const [x, y] = await Promise.all(
        [a, b].map((p) =>
          k.post(k.A, 'tech', `/radiology/studies/${p.studyIds[0]}/complete`, {
            usage: [{ consumableId: film, quantity: 1 }],
          }),
        ),
      );
      expect([x.status, y.status].sort()).toEqual([200, 409]);
      expect(await stock(film)).toBe(0);
      expect(await k.owner.radiologyStudyUsage.count({ where: { consumableId: film } })).toBe(1);
    });

    it('finishing the same scan twice at once reduces the stock once', async () => {
      const film = await k.newConsumable(k.A, { kind: 'FILM', onHand: 10 });
      const p = await k.paidScans(k.A);
      const body = { usage: [{ consumableId: film, quantity: 2 }] };
      const [x, y] = await Promise.all([
        k.post(k.A, 'tech', `/radiology/studies/${p.studyIds[0]}/complete`, body),
        k.post(k.A, 'tech', `/radiology/studies/${p.studyIds[0]}/complete`, body),
      ]);
      expect([x.status, y.status].sort()).toEqual([200, 409]);
      expect(await stock(film)).toBe(8);
      const again = await k.post(k.A, 'tech', `/radiology/studies/${p.studyIds[0]}/complete`, body);
      expect(again.status).toBe(409);
      expect(await stock(film)).toBe(8);
    });

    it("contrast stock cannot be used without contrast and consent; another hospital's or another branch's item is not available", async () => {
      const contrast = await k.newConsumable(k.A, { kind: 'CONTRAST', onHand: 5 });
      const p = await k.paidScans(k.A);
      const id = p.studyIds[0]!;
      const noContrast = await k.post(k.A, 'tech', `/radiology/studies/${id}/complete`, {
        usage: [{ consumableId: contrast, quantity: 1 }],
      });
      expect(noContrast.status).toBe(409);
      expect(noContrast.body.reason).toBe('CONTRAST_NOT_CONSENTED');
      const foreign = await k.newConsumable(k.B, { kind: 'FILM', onHand: 5 });
      const wrong = await k.post(k.A, 'tech', `/radiology/studies/${id}/complete`, {
        usage: [{ consumableId: foreign, quantity: 1 }],
      });
      expect(wrong.status).toBe(409);
      expect(wrong.body.reason).toBe('CONSUMABLE_NOT_AVAILABLE');
      const eastItem = await k.owner.radiologyConsumable.create({
        data: {
          tenantId: k.A.tenant,
          branchId: k.A.east,
          code: k.uniq('EAST'),
          name: 'East film',
          kind: 'FILM',
          unit: 'PACK',
          onHand: 5,
        },
      });
      const east = await k.post(k.A, 'tech', `/radiology/studies/${id}/complete`, {
        usage: [{ consumableId: eastItem.id, quantity: 1 }],
      });
      expect(east.status).toBe(409);
      expect(await stock(foreign)).toBe(5);
      expect((await study(id)).status).toBe('BILLED');
    });

    it('bad usage input is refused (negative, zero, text, too many, duplicates, unknown fields)', async () => {
      const film = await k.newConsumable(k.A, { kind: 'FILM', onHand: 50 });
      const p = await k.paidScans(k.A);
      const id = p.studyIds[0]!;
      const bad: object[] = [
        { usage: [{ consumableId: film, quantity: -1 }] },
        { usage: [{ consumableId: film, quantity: 0 }] },
        { usage: [{ consumableId: film, quantity: '2' }] },
        { usage: [{ consumableId: film, quantity: 1.5 }] },
        {
          usage: [
            { consumableId: film, quantity: 1 },
            { consumableId: film, quantity: 2 },
          ],
        },
        { usage: [{ consumableId: film, quantity: 1, price: 1 }] },
        { usage: 'x' },
        { usage: [], status: 'REPORTED' },
        { usage: Array.from({ length: 11 }, (_, i) => ({ consumableId: `c${i}`, quantity: 1 })) },
      ];
      for (const body of bad) {
        expect((await k.post(k.A, 'tech', `/radiology/studies/${id}/complete`, body)).status).toBe(
          400,
        );
      }
      expect(await stock(film)).toBe(50);
      expect((await study(id)).status).toBe('BILLED');
    });

    it('usage lines and stock moves of a scan are never changed afterwards', async () => {
      const film = await k.newConsumable(k.A, { kind: 'FILM', onHand: 5 });
      const p = await k.paidScans(k.A);
      await k.post(k.A, 'tech', `/radiology/studies/${p.studyIds[0]}/complete`, {
        usage: [{ consumableId: film, quantity: 2 }],
      });
      const line = await k.owner.radiologyStudyUsage.findFirstOrThrow({
        where: { studyId: p.studyIds[0]! },
      });
      await expect(
        k.owner.radiologyStudyUsage.update({ where: { id: line.id }, data: { quantity: 1 } }),
      ).rejects.toThrow();
      await expect(
        k.owner.radiologyStudyUsage.delete({ where: { id: line.id } }),
      ).rejects.toThrow();
    });

    it('once a scan is done a refund is refused through the real refund route', async () => {
      const p = await k.paidScans(k.A);
      await k.post(k.A, 'tech', `/radiology/studies/${p.studyIds[0]}/complete`, {});
      const res = await k.post(k.A, 'recv', `/opd/bills/${p.billId}/refund-requests`, {
        amountPaise: 5_000,
        reason: 'Patient asks',
        idempotencyKey: k.uniq('KEY-W1'),
      });
      expect(res.status).toBe(409);
      const bills = await k.get(k.A, 'recv', `/radiology/bills/${p.billId}`);
      expect(bills.body.refundBlocked).toBe(true);
    });
  });
});
