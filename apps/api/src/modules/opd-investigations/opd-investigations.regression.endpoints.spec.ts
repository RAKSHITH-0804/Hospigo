import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';

/**
 * Regression for the Radiology change of OPD tests: ordering and billing of LAB tests behave exactly as before, both
 * in a hospital that never had Radiology (C) and in one where Radiology is on but the visit holds lab tests only (A).
 * The shapes of the answers are compared key by key, so an added or missing field shows up here.
 */
describe('OPD tests ordering and billing are unchanged by Radiology (HTTP)', () => {
  jest.setTimeout(180_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('reg');
  });
  afterAll(async () => {
    await k.close();
  });

  const keys = (o: object) => Object.keys(o).sort();

  for (const label of ['C', 'A'] as const) {
    describe(`hospital ${label} (${label === 'C' ? 'no Radiology' : 'Radiology on, lab-only visits'})`, () => {
      const h = () => (label === 'C' ? k.C : k.A);

      it('the test search returns the same fields, in name order, limited', async () => {
        const res = await k.get(h(), 'doc', '/opd/investigations/tests?q=&limit=50');
        expect(res.status).toBe(200);
        expect(keys(res.body)).toEqual(['items']);
        for (const item of res.body.items) {
          expect(keys(item)).toEqual(['code', 'id', 'name']);
        }
        const names = res.body.items.map((i: Loose) => i.name as string);
        // Radiology on: the scans are listed too (the doctor orders both kinds from one box)
        expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
        expect(names).toEqual(expect.arrayContaining(['Blood sugar fasting', 'Lipid profile']));
        const one = await k.get(h(), 'doc', '/opd/investigations/tests?q=lipid&limit=1');
        expect(one.body.items.map((i: Loose) => i.code)).toEqual(['INVB']);
      });

      it('ordering replaces the tests still only ordered, and the order and pending shapes are unchanged', async () => {
        const v = await k.consulting(h());
        const first = await k.order(h(), v.id, [h().items.labA!, h().items.labB!]);
        expect(first.status).toBe(200);
        expect(keys(first.body)).toEqual(['orders']);
        for (const o of first.body.orders) {
          expect(keys(o)).toEqual([
            'billNumber',
            'chargeItemId',
            'code',
            'id',
            'name',
            'notTakenReason',
            'orderedAt',
            'resolvedAt',
            'status',
          ]);
          expect(o.status).toBe('ORDERED');
        }
        const second = await k.order(h(), v.id, [h().items.labB!]);
        expect(second.body.orders.map((o: Loose) => o.code)).toEqual(['INVB']);

        const pending = await k.get(h(), 'recvLab', '/opd/investigations/pending');
        expect(pending.status).toBe(200);
        expect(keys(pending.body)).toEqual(['items']);
        const mine = pending.body.items.find((i: Loose) => i.visitId === v.id);
        expect(keys(mine)).toEqual([
          'doctor',
          'orders',
          'patient',
          'token',
          'totalPaise',
          'visitId',
          'visitStatus',
        ]);
        expect(keys(mine.orders[0])).toEqual([
          'chargeItemId',
          'code',
          'id',
          'name',
          'orderedAt',
          'pricePaise',
        ]);
        expect(mine.visitStatus).toBe('IN_CONSULTATION');
        expect(mine.totalPaise).toBe(60_000);
      });

      it('billing: one test billed with the default cash payment, one declined with a reason; the replay returns the same bill', async () => {
        const v = await k.consulting(h());
        await k.order(h(), v.id, [h().items.labA!, h().items.labB!]);
        const ids = Object.fromEntries(
          (await k.get(h(), 'recvLab', `/opd/visits/${v.id}/investigations`)).body.orders.map(
            (o: Loose) => [o.code, o.id],
          ),
        );
        const key = k.uniq('KEY-REG');
        const body = {
          orderIds: [ids['INVA']],
          notTaken: [{ orderId: ids['INVB'], reason: 'Done elsewhere' }],
          idempotencyKey: key,
          expectedTotalPaise: 30_000,
        };
        const first = await k.post(h(), 'recvLab', `/opd/visits/${v.id}/investigation-bills`, body);
        expect(first.status).toBe(201);
        expect(first.body.replayed).toBe(false);
        expect(first.body.bill).toMatchObject({ billType: 'INVESTIGATION', totalPaise: 30_000 });
        expect(Object.fromEntries(first.body.orders.map((o: Loose) => [o.code, o.status]))).toEqual(
          {
            INVA: 'BILLED',
            INVB: 'NOT_TAKEN',
          },
        );
        const again = await k.post(h(), 'recvLab', `/opd/visits/${v.id}/investigation-bills`, body);
        expect(again.status).toBe(200);
        expect(again.body.replayed).toBe(true);
        expect(again.body.bill.id).toBe(first.body.bill.id);
        expect(
          await k.owner.bill.count({ where: { visitId: v.id, billType: 'INVESTIGATION' } }),
        ).toBe(1);
        const bill = await k.owner.bill.findFirstOrThrow({
          where: { visitId: v.id, billType: 'INVESTIGATION' },
        });
        expect(bill.paidPaise).toBe(30_000);
        // the visit no longer appears on the pending list
        const pending = await k.get(h(), 'recvLab', '/opd/investigations/pending');
        expect(pending.body.items.some((i: Loose) => i.visitId === v.id)).toBe(false);
      });

      it('a wrong total on screen collects nothing (409 PRICE_CHANGED); the lab bill needs the collect permission', async () => {
        const v = await k.consulting(h());
        await k.order(h(), v.id, [h().items.labA!]);
        const id = (await k.get(h(), 'recvLab', `/opd/visits/${v.id}/investigations`)).body
          .orders[0].id;
        const wrong = await k.post(h(), 'recvLab', `/opd/visits/${v.id}/investigation-bills`, {
          orderIds: [id],
          idempotencyKey: k.uniq('KEY-REG'),
          expectedTotalPaise: 1,
        });
        expect(wrong.status).toBe(409);
        expect(wrong.body.code).toBe('PRICE_CHANGED');
        expect(
          await k.owner.bill.count({ where: { visitId: v.id, billType: 'INVESTIGATION' } }),
        ).toBe(0);
        // a Radiology-counter-only person has no OPD collect permission
        expect(
          (
            await k.post(h(), 'tech', `/opd/visits/${v.id}/investigation-bills`, {
              orderIds: [id],
              idempotencyKey: k.uniq('KEY-REG'),
            })
          ).status,
        ).toBe(403);
      });

      it('R3: lab billing still needs opd.billing.collect (the Radiology collect code opens nothing here) and never makes a scan work item', async () => {
        const v = await k.consulting(h());
        await k.order(h(), v.id, [h().items.labA!]);
        const id = (await k.get(h(), 'recvLab', `/opd/visits/${v.id}/investigations`)).body
          .orders[0].id;
        if (label === 'A') {
          const counterOnly = await k.post(
            h(),
            'radCounter',
            `/opd/visits/${v.id}/investigation-bills`,
            {
              orderIds: [id],
              idempotencyKey: k.uniq('KEY-REGR'),
            },
          );
          expect(counterOnly.status).toBe(403);
        }
        const ok = await k.post(h(), 'recvLab', `/opd/visits/${v.id}/investigation-bills`, {
          orderIds: [id],
          idempotencyKey: k.uniq('KEY-REGL'),
        });
        expect(ok.status).toBe(201);
        expect(ok.body.bill).toMatchObject({ totalPaise: 30_000, paidPaise: 30_000 });
        expect(await k.owner.radiologyStudy.count({ where: { visitId: v.id } })).toBe(0);
        // the Radiology bill route refuses the same lab order whoever asks
        if (label === 'A') {
          const lab = await k.post(h(), 'radCounter', `/radiology/orders/${v.id}/bills`, {
            orderIds: [id],
            idempotencyKey: k.uniq('KEY-REGX'),
          });
          expect(lab.status).toBe(409);
        }
      });

      it('Investigations page: the combined bill of LAB tests only gives the OPD answer (same keys, same money), plus an empty scans list; the OPD routes stay as they were', async () => {
        const opdVisit = await k.consulting(h());
        await k.order(h(), opdVisit.id, [h().items.labA!]);
        const opdOrder = (await k.get(h(), 'recvLab', `/opd/visits/${opdVisit.id}/investigations`))
          .body.orders[0].id;
        const viaOpd = await k.post(
          h(),
          'recvLab',
          `/opd/visits/${opdVisit.id}/investigation-bills`,
          {
            orderIds: [opdOrder],
            idempotencyKey: k.uniq('KEY-REGH1'),
          },
        );
        const hubVisit = await k.consulting(h());
        await k.order(h(), hubVisit.id, [h().items.labA!]);
        const hubOrder = (await k.get(h(), 'recvLab', `/opd/visits/${hubVisit.id}/investigations`))
          .body.orders[0].id;
        const viaHub = await k.post(
          h(),
          'recvLab',
          `/radiology/investigations/${hubVisit.id}/bills`,
          { orderIds: [hubOrder], idempotencyKey: k.uniq('KEY-REGH2') },
        );
        expect(viaOpd.status).toBe(201);
        expect(viaHub.status).toBe(201);
        expect(keys(viaHub.body)).toEqual([...keys(viaOpd.body), 'scans'].sort());
        expect(keys(viaHub.body.bill)).toEqual(keys(viaOpd.body.bill));
        expect(viaHub.body.bill).toMatchObject({
          billType: 'INVESTIGATION',
          totalPaise: viaOpd.body.bill.totalPaise,
          paidPaise: viaOpd.body.bill.paidPaise,
          refundedPaise: 0,
        });
        expect(viaHub.body.bill.receipts).toHaveLength(1);
        expect(viaHub.body.scans).toEqual([]);
        expect(await k.owner.radiologyStudy.count({ where: { visitId: hubVisit.id } })).toBe(0);
        // the OPD pending list is still the lab list (no category field, as before)
        const pending = await k.get(h(), 'recvLab', '/opd/investigations/pending');
        expect(pending.status).toBe(200);
        for (const visit of pending.body.items) {
          for (const o of visit.orders) {
            expect(o).not.toHaveProperty('category');
          }
        }
      });
    });
  }
});
