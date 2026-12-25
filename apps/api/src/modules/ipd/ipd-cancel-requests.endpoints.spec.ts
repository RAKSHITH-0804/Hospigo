import type { INestApplication } from '@nestjs/common';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit, type IpdCast } from '../../database/ipd-test-kit';

prepareTestEnv();

/**
 * Approvals step 2 (docs/ipd/approvals-plan.md): who may admit asks to cancel, who may cancel decides. Approving
 * runs the same cancel as one step; a direct cancel closes a waiting request; nothing else is blocked meanwhile.
 */
describe('IPD cancel requests (hospigo_test)', () => {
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
  const { get, post, other, key, admit, deposit, account } = ipd;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  type World = IpdCast & { boss: string; bossId: string };
  /** The usual hospital plus a second Admin, of the main branch. */
  async function world(label: string): Promise<World> {
    const c = await ipd.hospital(label);
    const boss = await kit.person(c.h, 'wardboss', [c.h.main], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    return { ...c, boss: boss.token(c.h.main), bossId: boss.id };
  }

  const ask = (admissionId: string, token: string, extra: object = {}) =>
    post(`admissions/${admissionId}/cancellation-requests`, token, {
      reason: 'Admitted the wrong patient',
      idempotencyKey: key(),
      ...extra,
    });
  const asked = async (admissionId: string, token: string) =>
    (await ask(admissionId, token).expect(201)).body.id as string;
  const approve = (id: string, token: string, body: object = {}) =>
    post(`cancellation-requests/${id}/approve`, token, body);
  const decline = (id: string, token: string, body: object = { note: 'The patient is here' }) =>
    post(`cancellation-requests/${id}/reject`, token, body);
  const list = async (token: string) =>
    (await get('cancellation-requests', token).expect(200)).body;
  const count = async (token: string) =>
    (await get('waiting/cancellations', token).expect(200)).body.count as number;
  const requests = (admissionId: string) =>
    owner.ipdCancelRequest.findMany({ where: { admissionId }, orderBy: { requestedAt: 'asc' } });
  const statusOf = async (admissionId: string) =>
    (await owner.ipdAdmission.findUniqueOrThrow({ where: { id: admissionId } })).status;

  /**
   * Sends the same press twice while the admission is held, so that both are under way before either can
   * finish.
   */
  async function twice(admissionId: string, send: () => PromiseLike<{ status: number }>) {
    const { answers } = await owner.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM ipd_admissions WHERE id = ${admissionId} FOR NO KEY UPDATE`;
      const both = Promise.all([send(), send()]);
      await new Promise((resolve) => setTimeout(resolve, 700));
      // wrapped: the transaction must end, not wait for the answers
      return { answers: both };
    });
    return (await answers).map((r) => r.status);
  }

  it('takes a request from who may admit, once, with a reason, and changes nothing else', async () => {
    const c = await world('CA');
    const a = await admit(c, 1);
    for (const token of [c.reader, c.nurse, c.doctor, c.approver, c.nobody]) {
      await ask(a.id, token).expect(403);
    }
    await ask(a.id, '').expect(401);
    for (const body of [
      { reason: '', idempotencyKey: key() },
      { reason: 'x'.repeat(161), idempotencyKey: key() },
      { reason: 'x' },
      { reason: 'x', idempotencyKey: key(), status: 'APPROVED' },
    ]) {
      await post(`admissions/${a.id}/cancellation-requests`, c.reception, body).expect(400);
    }
    // another branch and another hospital do not find it
    await ask(a.id, c.receptionEast).expect(404);
    const stranger = await world('CB');
    await ask(a.id, stranger.reception).expect(404);

    const body = { reason: 'Admitted the wrong patient', idempotencyKey: key() };
    const first = await post(`admissions/${a.id}/cancellation-requests`, c.reception, body).expect(
      201,
    );
    // the same key again answers the same request; with other words it is refused
    await post(`admissions/${a.id}/cancellation-requests`, c.reception, body)
      .expect(201)
      .expect((r) => expect(r.body.id).toBe(first.body.id));
    for (const [token, changed] of [
      [c.reception, { ...body, reason: 'other' }],
      [c.boss, body],
    ] as const) {
      const refused = await post(`admissions/${a.id}/cancellation-requests`, token, changed);
      expect(refused.body.reason).toBe('REQUEST_KEY_REUSED');
    }
    expect((await ask(a.id, c.reception).expect(409)).body.reason).toBe(
      'CANCELLATION_ALREADY_ASKED',
    );
    expect(await requests(a.id)).toHaveLength(1);
    expect(await statusOf(a.id)).toBe('ADMITTED');

    // nothing is blocked while it waits
    await post(`admissions/${a.id}/transfer`, c.reception, {
      bedId: c.beds[2],
      fromBedId: c.beds[0],
      reason: 'Asked for a single room',
    }).expect(200);
    await post(`admissions/${a.id}/account/refresh`, c.reception).expect(200);

    // approving frees the bed held now, not the one held when it was asked
    await approve(first.body.id as string, c.boss).expect(200);
    const held = await owner.ipdBedAssignment.findMany({ where: { admissionId: a.id } });
    expect(held.filter((x) => x.toAt === null)).toEqual([]);
    expect(held.find((x) => x.bedId === c.beds[2])?.toAt).not.toBeNull();
    expect(
      (await owner.ipdBed.findUniqueOrThrow({ where: { id: c.beds[2]! } })).cleaningSince,
    ).not.toBeNull();
  });

  it('makes no request while something already stops a cancel', async () => {
    const c = await world('CC');
    const held = await admit(c, 0, null);
    await post(`admissions/${held.id}/deposits`, c.reception, deposit(10_000)).expect(201);
    expect((await ask(held.id, c.reception).expect(409)).body.reason).toBe('HAS_DEPOSIT');
    const charged = await admit(c, 0, null);
    await post(`admissions/${charged.id}/charges`, c.reception, {
      description: 'Dressing',
      quantity: 1,
      unitPricePaise: 100,
      date: (await account(c, charged.id)).today,
      idempotencyKey: key(),
    }).expect(201);
    expect((await ask(charged.id, c.reception).expect(409)).body.reason).toBe('HAS_CHARGES');
    expect(await requests(held.id)).toHaveLength(0);
    expect(await requests(charged.id)).toHaveLength(0);
    const gone = await admit(c, 0, null);
    await post(`admissions/${gone.id}/cancel`, c.admin, { reason: 'In error' }).expect(200);
    expect((await ask(gone.id, c.reception).expect(409)).body.reason).toBe('ADMISSION_CANCELLED');
  });

  it('shows who may cancel what approving would undo, and approving does it', async () => {
    const c = await world('CD');
    const a = await admit(c, 2);
    await post(`admissions/${a.id}/account/refresh`, c.reception).expect(200);
    await post(`admissions/${a.id}/tally`, c.nurse, {
      date: (await account(c, a.id)).today,
      kind: 'VISIT',
      doctorId: c.doctorId,
      quantity: 1,
      idempotencyKey: key(),
    }).expect(201);
    const daily = (await account(c, a.id)).postedPaise as number;
    expect(daily).toBeGreaterThan(0);
    const id = await asked(a.id, c.reception);

    for (const token of [c.reception, c.reader, c.approver, c.nurse, c.nobody]) {
      await get('cancellation-requests', token).expect(403);
      await approve(id, token).expect(403);
      await decline(id, token).expect(403);
    }
    await approve(id, '').expect(401);
    const stranger = await world('CE');
    await approve(id, stranger.admin).expect(404);
    await decline(id, stranger.admin).expect(404);
    expect((await list(stranger.admin)).waiting).toEqual([]);
    const east = await kit.person(c.h, 'eastboss', [c.h.east], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    await approve(id, east.token(c.h.east)).expect(404);
    expect((await list(east.token(c.h.east))).waiting).toEqual([]);

    const seen = await list(c.boss);
    expect(seen.counts).toEqual({ waiting: 1, approvedThisMonth: 0, declinedThisMonth: 0 });
    expect(seen.waiting[0]).toMatchObject({
      id,
      admissionId: a.id,
      ipNumber: a.ipNumber,
      reason: 'Admitted the wrong patient',
      mine: false,
      dailyChargesPaise: daily,
      unsignedTally: 1,
      bed: { wardName: 'G1', bedNo: 1 },
    });
    // who may cancel but not see charges is told no amount
    const plain = await kit.person(c.h, 'canceller', [c.h.main], {
      permissions: ['ipd.setup.write'],
      scope: 'BRANCH',
    });
    expect((await list(plain.token(c.h.main))).waiting[0]).not.toHaveProperty('dailyChargesPaise');

    await approve(id, c.boss, { extra: 1 }).expect(400);
    await approve(id, c.boss, { note: 'Checked with the desk' }).expect(200);
    const row = await owner.ipdAdmission.findUniqueOrThrow({
      where: { id: a.id },
      include: { assignments: true },
    });
    expect(row).toMatchObject({
      status: 'CANCELLED',
      cancelledBy: c.bossId,
      cancelReason: 'Admitted the wrong patient',
    });
    expect(row.assignments.every((x) => x.toAt !== null)).toBe(true);
    expect(
      (await owner.ipdBed.findUniqueOrThrow({ where: { id: c.beds[0]! } })).cleaningSince,
    ).not.toBeNull();
    expect((await account(c, a.id)).postedPaise).toBe(0);
    expect((await requests(a.id))[0]).toMatchObject({
      status: 'APPROVED',
      decidedBy: c.bossId,
      decisionNote: 'Checked with the desk',
    });
    // pressed again by the same person it answers; anyone else is told it was decided
    await approve(id, c.boss).expect(200);
    expect((await approve(id, c.admin).expect(409)).body.reason).toBe('ALREADY_DECIDED');
    expect((await decline(id, c.boss).expect(409)).body.reason).toBe('ALREADY_DECIDED');

    const lines = await owner.auditLog.findMany({
      where: { tenantId: c.h.tenant, entityId: a.id, action: { contains: 'CANCEL' } },
      orderBy: { createdAt: 'asc' },
    });
    const types = Object.fromEntries(lines.map((l) => [l.action, l.actionType]));
    expect(types).toEqual({
      // asking removes nothing
      IPD_CANCELLATION_REQUEST_CREATE: 'CREATE',
      IPD_CANCELLATION_APPROVE: 'UPDATE',
      IPD_ADMISSION_CANCEL: 'DELETE',
    });
    for (const line of lines) {
      expect(line.entityLabel).toBe(a.ipNumber);
      expect(JSON.stringify(line.metadata)).not.toMatch(/wrong patient|Checked|Ramesh/);
    }
  });

  it('never lets who asked decide, and says so', async () => {
    const c = await world('CF');
    const a = await admit(c);
    const id = await asked(a.id, c.boss);
    expect((await list(c.boss)).waiting[0].mine).toBe(true);
    expect((await approve(id, c.boss).expect(409)).body.reason).toBe('OWN_REQUEST');
    expect((await decline(id, c.boss).expect(409)).body.reason).toBe('OWN_REQUEST');
    expect(await statusOf(a.id)).toBe('ADMITTED');
    await approve(id, c.admin).expect(200);
    expect(await statusOf(a.id)).toBe('CANCELLED');
  });

  it('checks everything again at approval, and leaves the request waiting when refused', async () => {
    const c = await world('CG');
    const a = await admit(c);
    const id = await asked(a.id, c.reception);
    await post(`admissions/${a.id}/deposits`, c.reception, deposit(10_000)).expect(201);
    expect((await approve(id, c.boss).expect(409)).body.reason).toBe('HAS_DEPOSIT');
    expect((await requests(a.id))[0]!.status).toBe('REQUESTED');
    expect(await statusOf(a.id)).toBe('ADMITTED');
    await post(`admissions/${a.id}/refund-now`, c.admin, {
      amountPaise: 10_000,
      reason: 'Going home',
      lines: [{ modeCode: 'CASH', amountPaise: 10_000 }],
      references: {},
      idempotencyKey: key(),
    }).expect(201);
    await approve(id, c.boss).expect(200);
    expect(await statusOf(a.id)).toBe('CANCELLED');
  });

  it('declines with a note, shows the answer on the file, and may be asked again', async () => {
    const c = await world('CH');
    const a = await admit(c);
    const id = await asked(a.id, c.reception);
    await decline(id, c.boss, {}).expect(400);
    await decline(id, c.boss).expect(200);
    await decline(id, c.boss).expect(200);
    expect((await approve(id, c.boss).expect(409)).body.reason).toBe('ALREADY_DECIDED');
    expect(await statusOf(a.id)).toBe('ADMITTED');
    const file = (await get(`admissions/${a.id}`, c.reception).expect(200)).body;
    expect(file.cancelRequests).toEqual([
      expect.objectContaining({
        id,
        status: 'DECLINED',
        reason: 'Admitted the wrong patient',
        note: 'The patient is here',
      }),
    ]);
    const seen = await list(c.admin);
    expect(seen.counts).toEqual({ waiting: 0, approvedThisMonth: 0, declinedThisMonth: 1 });
    expect(seen.decided[0]).toMatchObject({ id, status: 'DECLINED' });
    const again = await asked(a.id, c.reception);
    expect(await requests(a.id)).toHaveLength(2);

    // another branch sees none of what was decided here, not even as a number
    await approve(again, c.boss).expect(200);
    expect((await list(c.admin)).counts).toEqual({
      waiting: 0,
      approvedThisMonth: 1,
      declinedThisMonth: 1,
    });
    const east = await kit.person(c.h, 'eastboss', [c.h.east], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    const there = await list(east.token(c.h.east));
    expect(there.decided).toEqual([]);
    expect(there.counts).toEqual({ waiting: 0, approvedThisMonth: 0, declinedThisMonth: 0 });
  });

  it('answers both when the same press is sent twice at once', async () => {
    const c = await world('CM');
    const a = await admit(c, 0, null);
    const yes = await asked(a.id, c.reception);
    expect(await twice(a.id, () => approve(yes, c.boss))).toEqual([200, 200]);
    expect(await statusOf(a.id)).toBe('CANCELLED');

    const b = await admit(c, 0, null);
    const no = await asked(b.id, c.reception);
    expect(await twice(b.id, () => decline(no, c.boss))).toEqual([200, 200]);
    // the same press of "Ask to cancel": one request, one line, both told of it
    const d = await admit(c, 0, null);
    const body = { reason: 'Admitted the wrong patient', idempotencyKey: key() };
    expect(
      await twice(d.id, () => post(`admissions/${d.id}/cancellation-requests`, c.reception, body)),
    ).toEqual([201, 201]);
    expect(await requests(d.id)).toHaveLength(1);
    expect(
      await owner.auditLog.count({
        where: {
          tenantId: c.h.tenant,
          entityId: d.id,
          action: 'IPD_CANCELLATION_REQUEST_CREATE',
        },
      }),
    ).toBe(1);

    // decided and written down once
    expect(
      await owner.auditLog.count({
        where: {
          tenantId: c.h.tenant,
          entityId: { in: [a.id, b.id] },
          action: { in: ['IPD_CANCELLATION_APPROVE', 'IPD_CANCELLATION_REJECT'] },
        },
      }),
    ).toBe(2);
  });

  it('lets an Admin still cancel in one step, which closes the waiting request', async () => {
    const c = await world('CI');
    const a = await admit(c);
    const id = await asked(a.id, c.reception);
    await post(`admissions/${a.id}/cancel`, c.boss, { reason: 'In error' }).expect(200);
    expect((await requests(a.id))[0]).toMatchObject({ status: 'CLOSED', decidedBy: c.bossId });
    expect((await approve(id, c.admin).expect(409)).body.reason).toBe('ALREADY_DECIDED');
    // also the Admin's own request
    const b = await admit(c, 0, null);
    await asked(b.id, c.boss);
    await post(`admissions/${b.id}/cancel`, c.boss, { reason: 'In error' }).expect(200);
    expect((await requests(b.id))[0]!.status).toBe('CLOSED');
    expect(await count(c.admin)).toBe(0);
  });

  it('keeps one answer when two things happen at once', async () => {
    const c = await world('CJ');
    for (let round = 0; round < 3; round += 1) {
      const a = await admit(c, 0, null);
      const asks = await Promise.all([ask(a.id, c.reception), ask(a.id, c.boss)]);
      expect(asks.map((r) => r.status).sort()).toEqual([201, 409]);

      const b = await admit(c, 0, null);
      const [asking, cancelling] = await Promise.all([
        ask(b.id, c.reception),
        post(`admissions/${b.id}/cancel`, c.boss, { reason: 'In error' }),
      ]);
      expect(cancelling.status).toBe(200);
      expect([201, 409]).toContain(asking.status);
      expect((await requests(b.id)).filter((r) => r.status === 'REQUESTED')).toHaveLength(0);

      const d = await admit(c, 0, null);
      const id = await asked(d.id, c.reception);
      const [approving, direct] = await Promise.all([
        approve(id, c.admin),
        post(`admissions/${d.id}/cancel`, c.boss, { reason: 'In error' }),
      ]);
      expect([approving.status, direct.status].sort()).toEqual([200, 409]);
      expect(await statusOf(d.id)).toBe('CANCELLED');
      expect((await requests(d.id))[0]!.status).toBe(
        approving.status === 200 ? 'APPROVED' : 'CLOSED',
      );

      const e = await admit(c, 0, null);
      const second = await asked(e.id, c.reception);
      const [yes, no] = await Promise.all([approve(second, c.admin), decline(second, c.boss)]);
      expect([yes.status, no.status].sort()).toEqual([200, 409]);
      expect(await statusOf(e.id)).toBe(yes.status === 200 ? 'CANCELLED' : 'ADMITTED');
    }
  });

  it('counts what others asked for in this branch, for the bell and both dashboards', async () => {
    const c = await world('CK');
    const a = await admit(c);
    const b = await admit(c, 0, null);
    await asked(a.id, c.reception);
    await asked(b.id, c.boss);
    expect(await count(c.admin)).toBe(2);
    expect(await count(c.boss)).toBe(1);
    const stranger = await world('CL');
    expect(await count(stranger.admin)).toBe(0);
    const east = await kit.person(c.h, 'eastboss', [c.h.east], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    expect(await count(east.token(c.h.east))).toBe(0);
    for (const token of [c.reception, c.reader, c.approver, c.nurse, c.nobody]) {
      await get('waiting/cancellations', token).expect(403);
    }
    await get('waiting/cancellations', '').expect(401);
    expect((await get('dashboard', c.boss).expect(200)).body.cancellationsToApprove).toBe(1);
    expect(
      (await other('/dashboard/summary', c.boss).expect(200)).body.ipd.cancellationsToApprove,
    ).toBe(1);
    expect((await get('dashboard', c.reception).expect(200)).body).not.toHaveProperty(
      'cancellationsToApprove',
    );

    await owner.branchModule.updateMany({
      where: { tenantId: c.h.tenant, branchId: c.h.main, module: { code: 'IPD' } },
      data: { restrictedByHospital: true },
    });
    await get('waiting/cancellations', c.admin).expect(403);
    await get('cancellation-requests', c.admin).expect(403);
    await ask(a.id, c.reception).expect(403);
  });
});
