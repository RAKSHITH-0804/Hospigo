import type { INestApplication } from '@nestjs/common';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit, type IpdCast } from '../../database/ipd-test-kit';

prepareTestEnv();

// the database stamps refunds and ledger rows with its own clock, so the app clock starts at the real time
const NOW = new Date();
const todayIn = (zone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());

describe('IPD deposit refunds (hospigo_test)', () => {
  jest.setTimeout(180_000);

  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  const ipd = ipdKit(
    () => app,
    owner,
    () => kit,
    () => clock.now(),
  );
  const { get, post, other, key, admit, account, deposit } = ipd;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const take = async (c: IpdCast, admissionId: string, amount: number, extra: object = {}) =>
    (
      await post(`admissions/${admissionId}/deposits`, c.reception, deposit(amount, extra)).expect(
        201,
      )
    ).body.id as string;
  const ask = (c: IpdCast, admissionId: string, amountPaise: unknown, token = c.reception) =>
    post(`admissions/${admissionId}/refund-requests`, token, {
      amountPaise,
      reason: 'Money back',
      idempotencyKey: key(),
    });
  const asked = async (c: IpdCast, admissionId: string, amount: number, token = c.reception) =>
    (await ask(c, admissionId, amount, token).expect(201)).body.id as string;
  /** The split the approvals screen shows for a waiting request, as the approval repeats it. */
  const shown = async (c: IpdCast, id: string) => {
    const body = (await get('refund-requests', c.approver).expect(200)).body;
    return body.waiting
      .find((r: { id: string }) => r.id === id)
      ?.lines.map((l: { modeCode: string; amountPaise: number }) => ({
        modeCode: l.modeCode,
        amountPaise: l.amountPaise,
      }));
  };
  const send = (c: IpdCast, id: string, body: object, token = c.approver) =>
    post(`refund-requests/${id}/approve`, token, body);
  const approve = async (c: IpdCast, id: string, extra: object = {}, token = c.approver) =>
    send(c, id, { lines: await shown(c, id), ...extra }, token);
  const decline = (c: IpdCast, id: string, token = c.approver, note = 'Not now') =>
    post(`refund-requests/${id}/reject`, token, { note });
  const list = async (c: IpdCast, token = c.approver) =>
    (await get('refund-requests', token).expect(200)).body;
  const refundsOf = (admissionId: string) =>
    owner.refund.findMany({ where: { admissionId }, orderBy: { amountPaise: 'asc' } });

  it('asks, lists how it goes back, approves and returns the money in the mode it came in', async () => {
    const c = await ipd.hospital('RA');
    const a = await admit(c, 1);
    await take(c, a.id, 100_000);
    const id = await asked(c, a.id, 40_000);

    const before = await list(c);
    expect(before.counts).toEqual({ waiting: 1, approvedThisMonth: 0, rejectedThisMonth: 0 });
    expect(before.waiting).toEqual([
      expect.objectContaining({
        id,
        admissionId: a.id,
        ipNumber: a.ipNumber,
        amountPaise: 40_000,
        reason: 'Money back',
        mine: false,
        depositPaise: 100_000,
        lines: [
          { modeCode: 'CASH', modeName: 'Cash', requiresReference: false, amountPaise: 40_000 },
        ],
      }),
    ]);

    expect((await approve(c, id)).status).toBe(200);
    const rows = await refundsOf(a.id);
    expect(rows).toEqual([
      expect.objectContaining({
        billId: null,
        amountPaise: 40_000,
        paymentModeId: c.cash,
        refundedBy: c.approverId,
      }),
    ]);
    const ledger = await owner.ledgerEntry.findFirstOrThrow({
      where: { admissionId: a.id, entryType: 'REFUND' },
    });
    expect(ledger).toMatchObject({ billId: null, amountPaise: 40_000 });
    expect(rows[0]!.refundedAt).toEqual(ledger.postedAt);

    const after = await list(c);
    expect(after.counts).toEqual({ waiting: 0, approvedThisMonth: 1, rejectedThisMonth: 0 });
    expect(after.waiting).toEqual([]);
    expect(after.decided).toEqual([
      expect.objectContaining({
        id,
        status: 'APPROVED',
        amountPaise: 40_000,
        refundNumber: expect.any(String),
      }),
    ]);
    const acc = await account(c, a.id);
    expect(acc).toMatchObject({
      depositPaise: 100_000,
      refundedPaise: 40_000,
      depositHeldPaise: 60_000,
      refundablePaise: 60_000,
      refunds: [{ amountPaise: 40_000, mode: 'Cash' }],
      refundRequests: [{ id, status: 'APPROVED', amountPaise: 40_000 }],
    });

    const lines = await owner.auditLog.findMany({
      where: { tenantId: c.h.tenant, action: { startsWith: 'IPD_REFUND' }, result: 'SUCCESS' },
    });
    expect(lines.map((l) => l.action).sort()).toEqual(
      expect.arrayContaining(['IPD_REFUND_APPROVE', 'IPD_REFUND_REQUEST_CREATE']),
    );
    expect(JSON.stringify(lines.map((l) => [l.metadata, l.entityLabel]))).not.toMatch(
      /Money back|40000|Ramesh/,
    );
  });

  it('never lets the person who asked decide, not even an Admin, not even by hand', async () => {
    const c = await ipd.hospital('RB');
    const a = await admit(c);
    await take(c, a.id, 10_000);
    const id = await asked(c, a.id, 5_000, c.admin);
    for (const res of [await approve(c, id, {}, c.admin), await decline(c, id, c.admin)]) {
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('OWN_REQUEST');
    }
    expect((await list(c, c.admin)).waiting[0].mine).toBe(true);
    await expect(
      owner.refundRequest.update({
        where: { id },
        data: {
          status: 'APPROVED',
          decidedBy: c.adminId,
          decidedAt: new Date(),
          refundNumber: 'X-1',
        },
      }),
    ).rejects.toThrow();
    expect(await refundsOf(a.id)).toEqual([]);
  });

  it('needs the right for each step, the branch and the hospital', async () => {
    const c = await ipd.hospital('RC');
    const stranger = await ipd.hospital('RD');
    const a = await admit(c);
    await take(c, a.id, 10_000);
    for (const token of [c.reader, c.nurse, c.doctor, c.nobody]) {
      await ask(c, a.id, 100, token).expect(403);
    }
    await ask(c, a.id, 100, '').expect(401);
    await ask(c, a.id, 100, c.receptionEast).expect(404);
    await ask(c, a.id, 100, stranger.reception).expect(404);
    const id = await asked(c, a.id, 100);
    for (const token of [c.reception, c.reader, c.nurse, c.doctor, c.nobody]) {
      await get('refund-requests', token).expect(403);
      expect((await approve(c, id, {}, token)).status).toBe(403);
      await decline(c, id, token).expect(403);
    }
    const eastApprover = await kit.person(c.h, 'appe', [c.h.east], {
      permissions: ['ipd.refunds.approve'],
      scope: 'BRANCH',
    });
    expect((await approve(c, id, {}, eastApprover.token(c.h.east))).status).toBe(404);
    expect((await approve(c, id, {}, stranger.approver)).status).toBe(404);
    expect((await list(c, stranger.approver)).waiting).toEqual([]);
    expect((await list(c, eastApprover.token(c.h.east))).waiting).toEqual([]);
    expect(await refundsOf(a.id)).toEqual([]);
  });

  it('never asks for more than the deposits less refunds less open requests', async () => {
    const c = await ipd.hospital('RE');
    const a = await admit(c);
    await take(c, a.id, 1_000);
    for (const amountPaise of [0, -5, 1.5, '100', undefined]) {
      await ask(c, a.id, amountPaise).expect(400);
    }
    await post(`admissions/${a.id}/refund-requests`, c.reception, {
      amountPaise: 1,
      reason: '  ',
      idempotencyKey: key(),
    }).expect(400);
    const above = await ask(c, a.id, 1_001).expect(409);
    expect(above.body).toMatchObject({
      reason: 'REFUND_ABOVE_REFUNDABLE',
      refundablePaise: 1_000,
      pendingPaise: 0,
    });
    // two requests at the same moment that together ask too much: one wins
    const two = await Promise.all([ask(c, a.id, 700), ask(c, a.id, 700)]);
    expect(two.map((r) => r.status).sort()).toEqual([201, 409]);
    const second = await ask(c, a.id, 301).expect(409);
    expect(second.body).toMatchObject({ refundablePaise: 1_000, pendingPaise: 700 });
    await ask(c, a.id, 300).expect(201);
    expect((await account(c, a.id)).refundablePaise).toBe(0);
    // an admission with no deposit has nothing to give back
    const b = await admit(c, 0, 1);
    await ask(c, b.id, 1).expect(409);
  });

  it('takes one key once and refuses it for anything else', async () => {
    const c = await ipd.hospital('RF');
    const a = await admit(c);
    await take(c, a.id, 1_000);
    const body = { amountPaise: 400, reason: 'Money back', idempotencyKey: key() };
    const path = `admissions/${a.id}/refund-requests`;
    const [first, again] = await Promise.all([
      post(path, c.reception, body),
      post(path, c.reception, body),
    ]);
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.body).toEqual(first.body);
    const changed = await post(path, c.reception, { ...body, amountPaise: 500 }).expect(409);
    expect(changed.body.reason).toBe('REQUEST_KEY_REUSED');
    expect(await owner.refundRequest.count({ where: { admissionId: a.id } })).toBe(1);
  });

  it('returns once when two people approve at the same moment, or one presses twice', async () => {
    const c = await ipd.hospital('RG');
    const a = await admit(c);
    await take(c, a.id, 1_000);
    const id = await asked(c, a.id, 600);
    const split = { lines: await shown(c, id) };
    const both = await Promise.all([send(c, id, split), send(c, id, split, c.admin)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await refundsOf(a.id)).map((r) => r.amountPaise)).toEqual([600]);
    const next = await asked(c, a.id, 400);
    const again = { lines: await shown(c, next) };
    const twice = await Promise.all([send(c, next, again), send(c, next, again)]);
    expect(twice.map((r) => r.status)).toEqual([200, 200]);
    expect((await refundsOf(a.id)).map((r) => r.amountPaise)).toEqual([400, 600]);
    const late = await decline(c, next).expect(409);
    expect(late.body.reason).toBe('ALREADY_DECIDED');
  });

  it('goes back from the latest deposit first, in its own mode, with the reference it needs', async () => {
    const c = await ipd.hospital('RH');
    const a = await admit(c);
    await take(c, a.id, 700);
    await take(c, a.id, 300, { paymentModeCode: 'UPI', referenceNo: 'IN-1' });
    const id = await asked(c, a.id, 500);
    expect((await list(c)).waiting[0].lines).toEqual([
      { modeCode: 'UPI', modeName: 'UPI', requiresReference: true, amountPaise: 300 },
      { modeCode: 'CASH', modeName: 'Cash', requiresReference: false, amountPaise: 200 },
    ]);
    const missing = await approve(c, id);
    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({ reason: 'REFERENCE_REQUIRED', paymentModeCode: 'UPI' });
    expect((await approve(c, id, { references: { UPI: '   ' } })).status).toBe(400);
    expect((await approve(c, id, { references: 'UPI' })).status).toBe(400);
    expect((await approve(c, id, { references: { UPI: 'OUT-9' }, amountPaise: 1 })).status).toBe(
      400,
    );
    expect(await refundsOf(a.id)).toEqual([]);
    expect(
      (await approve(c, id, { references: { UPI: 'OUT-9' }, note: 'Paid at desk' })).status,
    ).toBe(200);
    expect(await refundsOf(a.id)).toEqual([
      expect.objectContaining({ amountPaise: 200, paymentModeId: c.cash, referenceNo: null }),
      expect.objectContaining({ amountPaise: 300, paymentModeId: c.upi, referenceNo: 'OUT-9' }),
    ]);
    // what is left of the cash deposit can still go back, and no more
    await ask(c, a.id, 501).expect(409);
    expect((await approve(c, await asked(c, a.id, 500))).status).toBe(200);
    expect((await account(c, a.id)).depositHeldPaise).toBe(0);
  });

  it('refuses an approval when the money would no longer go back the way it was shown', async () => {
    const c = await ipd.hospital('RN');
    const a = await admit(c);
    await take(c, a.id, 500, { paymentModeCode: 'UPI', referenceNo: 'IN-1' });
    const id = await asked(c, a.id, 500);
    const seen = await shown(c, id);
    expect(seen).toEqual([{ modeCode: 'UPI', amountPaise: 500 }]);
    // a cash deposit meanwhile: the latest money is cash now
    await take(c, a.id, 500);
    const stale = await send(c, id, { lines: seen, references: { UPI: 'OUT-1' } });
    expect([stale.status, stale.body.reason]).toEqual([409, 'REFUND_PLAN_CHANGED']);
    expect((await send(c, id, {})).status).toBe(400);
    expect((await send(c, id, { lines: [] })).status).toBe(400);
    const extra = await send(c, id, {
      lines: await shown(c, id),
      references: { UPI: 'OUT-1' },
    });
    expect([extra.status, extra.body.reason]).toEqual([400, 'CHOICE_INVALID']);
    expect(await refundsOf(a.id)).toEqual([]);
    expect((await approve(c, id)).status).toBe(200);
    expect(await refundsOf(a.id)).toEqual([
      expect.objectContaining({ amountPaise: 500, paymentModeId: c.cash }),
    ]);
  });

  it('shows two deposits of one mode as one line, and writes a refund for each', async () => {
    const c = await ipd.hospital('RO');
    const a = await admit(c);
    await take(c, a.id, 200);
    await take(c, a.id, 300);
    const id = await asked(c, a.id, 450);
    expect(await shown(c, id)).toEqual([{ modeCode: 'CASH', amountPaise: 450 }]);
    expect((await approve(c, id)).status).toBe(200);
    expect((await refundsOf(a.id)).map((r) => r.amountPaise)).toEqual([150, 300]);
  });

  it('declines with a note, returns nothing and lets it be asked again', async () => {
    const c = await ipd.hospital('RI');
    const a = await admit(c);
    await take(c, a.id, 900);
    const id = await asked(c, a.id, 900);
    await post(`refund-requests/${id}/reject`, c.approver, {}).expect(400);
    await decline(c, id).expect(200);
    await decline(c, id).expect(200);
    await send(c, id, { lines: [{ modeCode: 'CASH', amountPaise: 900 }] }).expect(409);
    expect(await refundsOf(a.id)).toEqual([]);
    const after = await list(c);
    expect(after.counts.rejectedThisMonth).toBe(1);
    expect(after.decided[0]).toMatchObject({ status: 'REJECTED', decisionNote: 'Not now' });
    await ask(c, a.id, 900).expect(201);
  });

  it('keeps the sums right when a refund and a deposit, or a cancel, happen at the same moment', async () => {
    const c = await ipd.hospital('RJ');
    const a = await admit(c);
    await take(c, a.id, 1_000);
    const id = await asked(c, a.id, 1_000);
    const [approved, taken] = await Promise.all([
      approve(c, id),
      post(`admissions/${a.id}/deposits`, c.reception, deposit(500)),
    ]);
    expect([approved.status, taken.status]).toEqual([200, 201]);
    expect((await account(c, a.id)).depositHeldPaise).toBe(500);

    for (let round = 0; round < 3; round += 1) {
      const b = await admit(c, 0, null);
      await take(c, b.id, 200);
      const request = await asked(c, b.id, 200);
      const [refunded, cancelled] = await Promise.all([
        approve(c, request),
        post(`admissions/${b.id}/cancel`, c.admin, { reason: 'Error' }),
      ]);
      expect(refunded.status).toBe(200);
      const row = await owner.ipdAdmission.findUniqueOrThrow({ where: { id: b.id } });
      // cancelled only after all money had gone back; otherwise refused and still admitted
      expect([row.status, cancelled.status]).toEqual(
        cancelled.status === 200 ? ['CANCELLED', 200] : ['ADMITTED', 409],
      );
      if (cancelled.status === 409) expect(cancelled.body.reason).toBe('HAS_DEPOSIT');
    }
  });

  it('lets a fully refunded admission be cancelled, and returns money after a discharge', async () => {
    const c = await ipd.hospital('RK');
    const a = await admit(c, 0, null);
    await take(c, a.id, 800);
    await post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Error' }).expect(409);
    expect((await approve(c, await asked(c, a.id, 800))).status).toBe(200);
    await post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Error' }).expect(200);
    const gone = await ask(c, a.id, 1).expect(409);
    expect(gone.body.reason).toBe('ADMISSION_CANCELLED');

    const b = await admit(c, 0, 1);
    await take(c, b.id, 300);
    await owner.ipdAdmission.update({ where: { id: b.id }, data: { status: 'DISCHARGED' } });
    expect((await approve(c, await asked(c, b.id, 300))).status).toBe(200);
  });

  it('shows only the latest 100 decisions and says there are more', async () => {
    const c = await ipd.hospital('RP');
    const a = await admit(c, 1);
    await take(c, a.id, 100_000);
    // one more decision than the screen holds, written straight into the table
    await owner.refundRequest.createMany({
      data: Array.from({ length: 101 }, (_, i) => ({
        tenantId: c.h.tenant,
        branchId: c.h.main,
        admissionId: a.id,
        requestType: 'REFUND' as const,
        amountPaise: 1,
        reason: 'Money back',
        requestedBy: c.receptionId,
        idempotencyKey: `bulk-${i}-${a.id}`,
      })),
    });
    const before = await list(c);
    expect(before.counts.waiting).toBe(101);
    expect(before.waiting).toHaveLength(100);
    expect(before).not.toHaveProperty('moreDecided');
    await owner.refundRequest.updateMany({
      where: { admissionId: a.id },
      data: { status: 'REJECTED', decidedBy: c.approverId, decidedAt: NOW, decisionNote: 'No' },
    });
    const after = await list(c);
    expect(after.decided).toHaveLength(100);
    expect(after.moreDecided).toBe(true);
  });

  it('stops while discounts are above the charges', async () => {
    const c = await ipd.hospital('RL');
    const a = await admit(c);
    await take(c, a.id, 1_000);
    const id = await asked(c, a.id, 100);
    await owner.ipdDiscount.create({
      data: {
        tenantId: c.h.tenant,
        branchId: c.h.main,
        admissionId: a.id,
        entryType: 'DISCOUNT',
        amountPaise: 1,
        reason: 'Hardship',
        idempotencyKey: key(),
        approvedBy: c.adminId,
        createdAt: clock.now(),
      },
    });
    for (const res of [await approve(c, id), await ask(c, a.id, 100)]) {
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('DISCOUNT_ABOVE_CHARGES');
    }
  });

  it('shows deposits less refunds in the IPD group of the daily collection, matching the ledger', async () => {
    const c = await ipd.hospital('RM');
    const a = await admit(c);
    await take(c, a.id, 5_000);
    expect((await approve(c, await asked(c, a.id, 1_200))).status).toBe(200);
    // the patient's own record shows both, to who may see IPD charges
    const desk = await kit.person(c.h, 'overview', [c.h.main], {
      scope: 'BRANCH',
      permissions: ['patients.registry.read', 'ipd.charges.read'],
    });
    const overview = (
      await other(`/patients/${a.patientId}/overview`, desk.token(c.h.main)).expect(200)
    ).body;
    expect(overview.ipdDeposits).toEqual({ depositPaise: 5_000, refundedPaise: 1_200 });
    await ask(c, a.id, 1_000_000_001).expect(400);
    const reports = await kit.person(c.h, 'reports', [c.h.main], {
      scope: 'BRANCH',
      permissions: ['opd.reports.read'],
    });
    const report = (
      await other(
        `/opd/reports/daily-collection?date=${todayIn('Asia/Kolkata')}`,
        reports.token(c.h.main),
      ).expect(200)
    ).body;
    expect(report.byBillType).toEqual([
      expect.objectContaining({
        key: 'IPD_DEPOSIT',
        collectedPaise: 5_000,
        refundedPaise: 1_200,
        netPaise: 3_800,
        refunds: 1,
      }),
    ]);
    expect(report.ledger).toEqual({ paymentPaise: 5_000, refundPaise: 1_200, matches: true });
  });
});
