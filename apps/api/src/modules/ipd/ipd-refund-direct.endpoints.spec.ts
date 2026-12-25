import type { INestApplication } from '@nestjs/common';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit, PER_DAY, type IpdCast } from '../../database/ipd-test-kit';

prepareTestEnv();

/**
 * Approvals steps 3 and 4 (docs/ipd/approvals-plan.md): a Super Admin or Admin refunds a deposit alone, in one
 * step, within the branch's limit. Ordinary two-person refunds are covered, unchanged, by
 * ipd-refunds.endpoints.spec.ts.
 */
describe('IPD refunds by one Admin, and the limit (hospigo_test)', () => {
  jest.setTimeout(180_000);

  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  const ipd = ipdKit(
    () => app,
    owner,
    () => kit,
    () => clock.now(),
  );
  const { get, post, put, key, admit, account, deposit } = ipd;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  type Cast = IpdCast & { branchAdmin: string; branchAdminId: string };
  /** The usual cast, with the ready-made Admin of the main branch. */
  async function hospital(label: string): Promise<Cast> {
    const c = await ipd.hospital(label);
    const person = await kit.person(c.h, 'wardadmin', [c.h.main], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    return { ...c, branchAdmin: person.token(c.h.main), branchAdminId: person.id };
  }

  const take = (c: IpdCast, admissionId: string, amount: number, extra: object = {}) =>
    post(`admissions/${admissionId}/deposits`, c.reception, deposit(amount, extra)).expect(201);
  /** An admission holding a cash deposit. */
  async function held(c: Cast, amount = 100_000) {
    const a = await admit(c, 0, null);
    await take(c, a.id, amount);
    return a;
  }
  const split = (admissionId: string, amountPaise: unknown, token: string) =>
    get(`admissions/${admissionId}/refund-now?amountPaise=${String(amountPaise)}`, token);
  const cashBody = (amountPaise: number, extra: object = {}) => ({
    amountPaise,
    reason: 'Going home',
    lines: [{ modeCode: 'CASH', amountPaise }],
    references: {},
    idempotencyKey: key(),
    ...extra,
  });
  const now = (admissionId: string, token: string, body: object) =>
    post(`admissions/${admissionId}/refund-now`, token, body);
  const ask = (c: IpdCast, admissionId: string, amountPaise: number, token = c.reception) =>
    post(`admissions/${admissionId}/refund-requests`, token, {
      amountPaise,
      reason: 'Money back',
      idempotencyKey: key(),
    });
  const limit = (token: string, limitPaise: unknown) =>
    put('settings/refund-limit', token, { limitPaise });
  const requestsOf = (admissionId: string) =>
    owner.refundRequest.findMany({ where: { admissionId }, orderBy: { requestedAt: 'asc' } });
  const paidBack = async (admissionId: string) =>
    (await owner.refund.aggregate({ where: { admissionId }, _sum: { amountPaise: true } }))._sum
      .amountPaise ?? 0;

  it('refunds in one step, marked for ever, with a log line that holds no amount and no name', async () => {
    const c = await hospital('DA');
    const a = await held(c);
    expect((await split(a.id, 40_000, c.branchAdmin).expect(200)).body).toEqual({
      amountPaise: 40_000,
      lines: [
        { modeCode: 'CASH', modeName: 'Cash', requiresReference: false, amountPaise: 40_000 },
      ],
    });
    // looking writes nothing
    expect(await requestsOf(a.id)).toEqual([]);

    const made = await now(a.id, c.branchAdmin, cashBody(40_000)).expect(201);
    const [row] = await requestsOf(a.id);
    expect(row).toMatchObject({
      id: made.body.id,
      direct: true,
      status: 'APPROVED',
      requestedBy: c.branchAdminId,
      decidedBy: c.branchAdminId,
      refundNumber: expect.any(String),
    });
    const refund = await owner.refund.findFirstOrThrow({ where: { admissionId: a.id } });
    expect(refund).toMatchObject({
      requestId: row!.id,
      amountPaise: 40_000,
      refundedBy: c.branchAdminId,
    });
    expect(await account(c, a.id)).toMatchObject({
      depositHeldPaise: 60_000,
      refundRequests: [{ id: made.body.id, direct: true, status: 'APPROVED' }],
    });
    // the approvals screen marks it
    const listed = (await get('refund-requests', c.approver).expect(200)).body;
    expect(listed.waiting).toEqual([]);
    expect(listed.decided).toEqual([expect.objectContaining({ id: made.body.id, direct: true })]);

    const line = await owner.auditLog.findFirstOrThrow({
      where: { tenantId: c.h.tenant, action: 'IPD_REFUND_DIRECT_CREATE' },
    });
    expect(line).toMatchObject({
      entityLabel: a.ipNumber,
      result: 'SUCCESS',
      actorUserId: c.branchAdminId,
    });
    expect(JSON.stringify([line.metadata, line.entityLabel])).not.toMatch(/40000|Going|Ramesh/);
    // the split read is logged too, under the IP number only
    expect(
      await owner.auditLog.count({
        where: { tenantId: c.h.tenant, action: 'IPD_REFUND_SPLIT_VIEW', entityLabel: a.ipNumber },
      }),
    ).toBe(1);
  });

  it('asks for the references and the split that was shown, and pays nothing when they differ', async () => {
    const c = await hospital('DB');
    const a = await admit(c, 0, null);
    await take(c, a.id, 30_000);
    await take(c, a.id, 20_000, { paymentModeCode: 'UPI', referenceNo: 'UPI-1' });
    const shown = (await split(a.id, 25_000, c.branchAdmin).expect(200)).body.lines;
    expect(shown.map((l: { modeCode: string }) => l.modeCode)).toEqual(['UPI', 'CASH']);
    const lines = shown.map((l: { modeCode: string; amountPaise: number }) => ({
      modeCode: l.modeCode,
      amountPaise: l.amountPaise,
    }));
    const body = (extra: object) => ({
      amountPaise: 25_000,
      reason: 'Going home',
      lines,
      idempotencyKey: key(),
      ...extra,
    });
    const missing = await now(a.id, c.branchAdmin, body({})).expect(400);
    expect(missing.body).toMatchObject({ reason: 'REFERENCE_REQUIRED', paymentModeCode: 'UPI' });
    const other = await now(
      a.id,
      c.branchAdmin,
      body({ lines: [{ modeCode: 'CASH', amountPaise: 25_000 }], references: { CASH: 'x' } }),
    ).expect(409);
    expect(other.body.reason).toBe('REFUND_PLAN_CHANGED');
    await now(a.id, c.branchAdmin, body({ references: { UPI: 'R-2', CARD: 'x' } })).expect(400);
    expect([await requestsOf(a.id), await paidBack(a.id)]).toEqual([[], 0]);

    await now(a.id, c.branchAdmin, body({ references: { UPI: 'R-2' } })).expect(201);
    expect(await paidBack(a.id)).toBe(25_000);
  });

  it('is for a ready-made Super Admin or Admin of the branch only', async () => {
    const c = await hospital('DC');
    const stranger = await hospital('DD');
    const a = await held(c);
    const eastAdmin = await kit.person(c.h, 'eastadmin', [c.h.east], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    // the approver holds ipd.refunds.approve through a role of their own: not enough
    for (const token of [c.approver, c.reception, c.reader, c.nurse, c.doctor, c.nobody]) {
      await split(a.id, 100, token).expect(403);
      await now(a.id, token, cashBody(100)).expect(403);
    }
    await now(a.id, eastAdmin.token(c.h.main), cashBody(100)).expect(403);
    await now(a.id, eastAdmin.token(c.h.east), cashBody(100)).expect(404);
    await now(a.id, stranger.branchAdmin, cashBody(100)).expect(404);
    await now(a.id, '', cashBody(100)).expect(401);
    expect([await requestsOf(a.id), await paidBack(a.id)]).toEqual([[], 0]);
    // only who may refund alone is told so
    expect(await account(c, a.id)).not.toHaveProperty('refundAlone');
    const seen = await get(`admissions/${a.id}/account`, c.branchAdmin).expect(200);
    expect(seen.body.refundAlone).toEqual({
      limitPaise: null,
      maxPaise: 100_000,
      waitingPaise: 0,
    });
    await now(a.id, c.admin, cashBody(100)).expect(201);
  });

  it('pays once when pressed twice, at once or later, and never reuses a key for something else', async () => {
    const c = await hospital('DE');
    const a = await held(c);
    const body = cashBody(10_000);
    const both = await Promise.all([
      now(a.id, c.branchAdmin, body),
      now(a.id, c.branchAdmin, body),
    ]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    expect(both[0]!.body.id).toBe(both[1]!.body.id);
    expect((await now(a.id, c.branchAdmin, body).expect(201)).body.id).toBe(both[0]!.body.id);
    expect(await paidBack(a.id)).toBe(10_000);
    expect(await requestsOf(a.id)).toHaveLength(1);

    for (const res of [
      // another amount, another person
      await now(a.id, c.branchAdmin, {
        ...body,
        amountPaise: 9_000,
        lines: cashBody(9_000).lines,
      }),
      await now(a.id, c.admin, body),
      // the key of a one-person refund does not answer a request for approval
      await post(`admissions/${a.id}/refund-requests`, c.branchAdmin, {
        amountPaise: 10_000,
        reason: 'Going home',
        idempotencyKey: body.idempotencyKey,
      }),
    ]) {
      expect([res.status, res.body.reason]).toEqual([409, 'REQUEST_KEY_REUSED']);
    }
    expect(await paidBack(a.id)).toBe(10_000);
  });

  it('leaves the money of a waiting request to the person who decides it', async () => {
    const c = await hospital('DF');
    const a = await held(c);
    const id = (await ask(c, a.id, 60_000).expect(201)).body.id as string;
    const seen = await get(`admissions/${a.id}/account`, c.branchAdmin).expect(200);
    expect(seen.body.refundAlone).toMatchObject({ maxPaise: 40_000, waitingPaise: 60_000 });
    const above = await now(a.id, c.branchAdmin, cashBody(40_001)).expect(409);
    expect(above.body.reason).toBe('REFUND_ABOVE_REFUNDABLE');
    await now(a.id, c.branchAdmin, cashBody(40_000)).expect(201);
    // the waiting one is still decided by another person, as before
    await post(`refund-requests/${id}/approve`, c.branchAdmin, {
      lines: [{ modeCode: 'CASH', amountPaise: 60_000 }],
    }).expect(200);
    expect(await paidBack(a.id)).toBe(100_000);
  });

  it('keeps the two-person rule for an Admin who asked', async () => {
    const c = await hospital('DG');
    const a = await held(c);
    const id = (await ask(c, a.id, 5_000, c.branchAdmin).expect(201)).body.id as string;
    const own = await post(`refund-requests/${id}/approve`, c.branchAdmin, {
      lines: [{ modeCode: 'CASH', amountPaise: 5_000 }],
    }).expect(409);
    expect(own.body.reason).toBe('OWN_REQUEST');
    expect(await paidBack(a.id)).toBe(0);
  });

  it('refuses a cancelled admission and discounts above charges, as asking and approving do', async () => {
    const c = await hospital('DH');
    const a = await held(c);
    await owner.ipdDiscount.create({
      data: {
        tenantId: c.h.tenant,
        branchId: c.h.main,
        admissionId: a.id,
        entryType: 'DISCOUNT',
        amountPaise: 10 * PER_DAY,
        reason: 'x',
        idempotencyKey: key(),
        approvedBy: c.adminId,
        createdAt: new Date(),
      },
    });
    for (const res of [
      await split(a.id, 100, c.branchAdmin),
      await now(a.id, c.branchAdmin, cashBody(100)),
    ]) {
      expect([res.status, res.body.reason]).toEqual([409, 'DISCOUNT_ABOVE_CHARGES']);
    }
    const gone = await admit(c, 0, null);
    await post(`admissions/${gone.id}/cancel`, c.admin, { reason: 'In error' }).expect(200);
    const res = await now(gone.id, c.branchAdmin, cashBody(100)).expect(409);
    expect(res.body.reason).toBe('ADMISSION_CANCELLED');
    expect(await paidBack(a.id)).toBe(0);
  });

  it('refuses a body or an amount that is not whole and complete', async () => {
    const c = await hospital('DI');
    const a = await held(c);
    await now(a.id, c.branchAdmin, {}).expect(400);
    for (const wrong of [
      { amountPaise: 0 },
      { amountPaise: 10.5 },
      // the mark is the server's to set
      { direct: false },
      { reason: '' },
      { idempotencyKey: undefined },
      { lines: [] },
    ]) {
      await now(a.id, c.branchAdmin, cashBody(100, wrong)).expect(400);
    }
    for (const amount of ['ten', 0, -1, 1.5]) await split(a.id, amount, c.branchAdmin).expect(400);
    await get(`admissions/${a.id}/refund-now`, c.branchAdmin).expect(400);
    expect(await paidBack(a.id)).toBe(0);
  });

  describe('the refund alone limit', () => {
    it('adds up every one-person refund of the admission, so it cannot be split', async () => {
      const c = await hospital('LA');
      const a = await held(c);
      const b = await held(c);
      await limit(c.admin, 50_000).expect(200);
      const seen = await get(`admissions/${a.id}/account`, c.branchAdmin).expect(200);
      expect(seen.body.refundAlone).toMatchObject({ limitPaise: 50_000, maxPaise: 50_000 });

      await now(a.id, c.branchAdmin, cashBody(30_000)).expect(201);
      for (const res of [
        await split(a.id, 20_001, c.branchAdmin),
        await now(a.id, c.branchAdmin, cashBody(20_001)),
      ]) {
        expect([res.status, res.body.reason]).toEqual([409, 'REFUND_ABOVE_ALONE_LIMIT']);
        expect(res.body.leftPaise).toBe(20_000);
      }
      await now(a.id, c.branchAdmin, cashBody(20_000)).expect(201);
      await now(a.id, c.branchAdmin, cashBody(1)).expect(409);
      expect(await paidBack(a.id)).toBe(50_000);
      // each admission has its own
      await now(b.id, c.branchAdmin, cashBody(50_000)).expect(201);

      // above it, the usual two people
      const id = (await ask(c, a.id, 50_000, c.branchAdmin).expect(201)).body.id as string;
      await post(`refund-requests/${id}/approve`, c.admin, {
        lines: [{ modeCode: 'CASH', amountPaise: 50_000 }],
      }).expect(200);
    });

    it('does not count the refunds that two people made', async () => {
      const c = await hospital('LE');
      const a = await held(c);
      await limit(c.admin, 50_000).expect(200);
      const id = (await ask(c, a.id, 50_000).expect(201)).body.id as string;
      await post(`refund-requests/${id}/approve`, c.approver, {
        lines: [{ modeCode: 'CASH', amountPaise: 50_000 }],
      }).expect(200);
      const seen = await get(`admissions/${a.id}/account`, c.branchAdmin).expect(200);
      expect(seen.body.refundAlone).toMatchObject({ limitPaise: 50_000, maxPaise: 50_000 });
      await now(a.id, c.branchAdmin, cashBody(50_000)).expect(201);
      expect(await paidBack(a.id)).toBe(100_000);
    });

    it('counts two presses with different keys one after the other', async () => {
      const c = await hospital('LB');
      const a = await held(c);
      await limit(c.admin, 50_000).expect(200);
      const both = await Promise.all([
        now(a.id, c.branchAdmin, cashBody(30_000)),
        now(a.id, c.branchAdmin, cashBody(30_000)),
      ]);
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await paidBack(a.id)).toBe(30_000);
    });

    it('does not limit the Super Admin, whose refunds count for the Admin all the same', async () => {
      const c = await hospital('LC');
      const a = await held(c);
      await limit(c.admin, 0).expect(200);
      // 0: an Admin never refunds alone
      const never = await now(a.id, c.branchAdmin, cashBody(1)).expect(409);
      expect(never.body.reason).toBe('REFUND_ABOVE_ALONE_LIMIT');
      await now(a.id, c.admin, cashBody(70_000)).expect(201);
      const seen = await get(`admissions/${a.id}/account`, c.admin).expect(200);
      expect(seen.body.refundAlone).toMatchObject({ limitPaise: null, maxPaise: 30_000 });
      await limit(c.admin, 80_000).expect(200);
      expect(
        (await get(`admissions/${a.id}/account`, c.branchAdmin).expect(200)).body.refundAlone,
      ).toMatchObject({ limitPaise: 80_000, maxPaise: 10_000 });
      // empty again: no limit
      await limit(c.admin, null).expect(200);
      await now(a.id, c.branchAdmin, cashBody(30_000)).expect(201);
    });

    it('is set by the Super Admin only, for one branch, and only read by an Admin', async () => {
      const c = await hospital('LD');
      const custom = await kit.person(c.h, 'setupper', [c.h.main], {
        permissions: ['ipd.setup.write'],
        scope: 'BRANCH',
      });
      for (const token of [c.branchAdmin, custom.token(c.h.main), c.reception, c.nobody]) {
        await limit(token, 100).expect(403);
        await limit(token, null).expect(403);
      }
      const view = async (token: string) =>
        (await get('setup', token).expect(200)).body.refundAloneLimit;
      expect(await view(c.branchAdmin)).toEqual({ limitPaise: null, canEdit: false });
      expect(await view(c.admin)).toEqual({ limitPaise: null, canEdit: true });

      await limit(c.admin, 25_000).expect(200);
      expect(await view(c.branchAdmin)).toEqual({ limitPaise: 25_000, canEdit: false });
      const east = await owner.ipdSettings.findMany({
        where: { tenantId: c.h.tenant, branchId: c.h.east },
      });
      expect(east).toEqual([]);

      for (const wrong of [-1, 1.5, '100', 1_000_000_001]) await limit(c.admin, wrong).expect(400);
      // leaving the field out never removes the limit
      await put('settings/refund-limit', c.admin, {}).expect(400);
      // and the amounts form can neither carry it nor blank it
      const amounts = {
        nursingChargePaise: 0,
        dutyDoctorChargePaise: 0,
        depositIpdPaise: 0,
        depositSurgeryPaise: 0,
        billAlertPaise: 0,
      };
      await put('settings', c.branchAdmin, { ...amounts, adminRefundAloneLimitPaise: null }).expect(
        400,
      );
      await put('settings', c.branchAdmin, amounts).expect(200);
      expect(await view(c.admin)).toMatchObject({ limitPaise: 25_000 });

      const lines = await owner.auditLog.findMany({
        where: { tenantId: c.h.tenant, action: 'IPD_REFUND_LIMIT_UPDATE', result: 'SUCCESS' },
      });
      expect(lines).toHaveLength(1);
      expect(lines[0]!.actorUserId).toBe(c.adminId);
      expect(JSON.stringify([lines[0]!.metadata, lines[0]!.entityLabel])).not.toMatch(/25000/);
    });
  });
});
