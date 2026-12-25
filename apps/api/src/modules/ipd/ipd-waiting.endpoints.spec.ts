import type { INestApplication } from '@nestjs/common';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit, PER_DAY, type IpdCast } from '../../database/ipd-test-kit';

prepareTestEnv();

/**
 * Approvals step 1 (docs/ipd/approvals-plan.md): what waits for an Admin, counted once and shown in the bell,
 * the IPD dashboard and the Home dashboard. Of the active branch, only to who may act, never one's own request.
 */
describe('IPD waiting items (hospigo_test)', () => {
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
  const { get, post, put, other, key, admit, deposit } = ipd;
  const today = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(clock.now());

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const count = async (kind: 'refunds' | 'discounts' | 'visit-fees', token: string) =>
    (await get(`waiting/${kind}`, token).expect(200)).body.count as number;
  const dashboard = async (token: string) => (await get('dashboard', token).expect(200)).body;
  const home = async (token: string) => (await other('/dashboard/summary', token).expect(200)).body;

  async function held(c: IpdCast, amount = 100_000) {
    const a = await admit(c, 0, null);
    await post(`admissions/${a.id}/deposits`, c.reception, deposit(amount)).expect(201);
    return a;
  }
  const ask = (admissionId: string, token: string) =>
    post(`admissions/${admissionId}/refund-requests`, token, {
      amountPaise: 100,
      reason: 'Money back',
      idempotencyKey: key(),
    }).expect(201);

  /** A discount written past the application's own check, as an old account could hold one. */
  const discount = (
    c: IpdCast,
    admissionId: string,
    amountPaise: number,
    reverses?: string,
    branchId = c.h.main,
  ) =>
    owner.ipdDiscount.create({
      data: {
        tenantId: c.h.tenant,
        branchId,
        admissionId,
        entryType: reverses ? 'REVERSAL' : 'DISCOUNT',
        reversesId: reverses ?? null,
        amountPaise,
        reason: 'x',
        idempotencyKey: key(),
        approvedBy: c.adminId,
        createdAt: new Date(),
      },
    });

  /**
   * The other branch of the same hospital: an admission of its own, waiting for a bed, under the same
   * consultant, and an Admin of that branch only.
   */
  async function eastSide(c: IpdCast) {
    await owner.userBranch.create({
      data: { tenantId: c.h.tenant, userId: c.doctorUserId, branchId: c.h.east },
    });
    const patient = await owner.patient.create({
      data: {
        tenantId: c.h.tenant,
        uhid: `UHE-${c.h.code}`.slice(0, 40),
        registeredBranchId: c.h.east,
        name: 'Lakshmi Nair',
        gender: 'F',
        createdBy: c.receptionId,
      },
    });
    const made = await post('admissions', c.receptionEast, {
      patientId: patient.id,
      source: 'OPD',
      consultantId: c.doctorId,
      reason: 'Observation',
      mlc: false,
      insured: false,
      idempotencyKey: key(),
      admittedAt: clock.now().toISOString(),
    }).expect(201);
    const boss = await kit.person(c.h, 'eastboss', [c.h.east], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    return { admissionId: made.body.id as string, admin: boss.token(c.h.east) };
  }

  it('counts the refunds others asked for, in this branch, for who may approve', async () => {
    const c = await ipd.hospital('WA');
    const stranger = await ipd.hospital('WB');
    const a = await held(c);
    await ask(a.id, c.reception);
    await ask(a.id, c.approver);
    // an OPD bill refund that waits is not a deposit refund
    const bill = await ipd.opdBill(c, a.patientId);
    await ipd
      .otherPost(`/opd/bills/${bill.billId}/refund-requests`, bill.desk, {
        amountPaise: 100,
        reason: 'Wrong fee',
        idempotencyKey: key(),
      })
      .expect(201);
    expect(await count('refunds', c.approver)).toBe(1);
    expect(await count('refunds', c.admin)).toBe(2);
    expect(await count('refunds', stranger.admin)).toBe(0);
    const eastApprover = await kit.person(c.h, 'appe', [c.h.east], {
      permissions: ['ipd.refunds.approve'],
      scope: 'BRANCH',
    });
    expect(await count('refunds', eastApprover.token(c.h.east))).toBe(0);
    for (const token of [c.reception, c.reader, c.nurse, c.doctor, c.nobody]) {
      await get('waiting/refunds', token).expect(403);
    }
    await get('waiting/refunds', '').expect(401);

    // the dashboards say the same
    expect(await dashboard(c.admin)).toMatchObject({ refundsToApprove: 2 });
    expect((await home(c.admin)).ipd).toMatchObject({ refundsToApprove: 2 });
    expect((await home(c.approver)).ipd).toEqual({ refundsToApprove: 1 });
  });

  it('counts admissions whose discounts are more than their charges', async () => {
    const c = await ipd.hospital('WC');
    const a = await admit(c, 1);
    const covered = await admit(c, 1, 1);
    await post(`admissions/${a.id}/account/refresh`, c.reception).expect(200);
    await post(`admissions/${covered.id}/account/refresh`, c.reception).expect(200);
    await discount(c, covered.id, PER_DAY);
    expect(await count('discounts', c.admin)).toBe(0);

    const big = await discount(c, a.id, PER_DAY + 1);
    // no charge at all
    const b = await admit(c, 0, null);
    await discount(c, b.id, 100);
    // one of the other branch, which the main branch never counts
    const east = await eastSide(c);
    await discount(c, east.admissionId, 100, undefined, c.h.east);
    expect(await count('discounts', east.admin)).toBe(1);
    expect(await dashboard(east.admin)).toMatchObject({ discountsAboveCharges: 1 });
    expect((await home(east.admin)).ipd.discountsAboveCharges).toBe(1);
    expect(await count('discounts', c.admin)).toBe(2);
    const seen = await dashboard(c.admin);
    expect(seen.discountsAboveCharges).toBe(2);
    expect(seen.discountAdmissions).toEqual(
      [
        { id: a.id, ipNumber: a.ipNumber },
        { id: b.id, ipNumber: b.ipNumber },
      ].sort((x, y) => x.ipNumber.localeCompare(y.ipNumber)),
    );
    expect((await home(c.admin)).ipd.discountsAboveCharges).toBe(2);

    // taking the discount back puts it right
    await discount(c, a.id, PER_DAY + 1, big.id);
    expect(await count('discounts', c.admin)).toBe(1);
    for (const token of [c.reception, c.approver, c.nurse, c.nobody]) {
      await get('waiting/discounts', token).expect(403);
    }
    const stranger = await ipd.hospital('WD');
    expect(await count('discounts', stranger.admin)).toBe(0);
  });

  it('counts waiting visits whose doctor has no visit fee, until the fee is set', async () => {
    const c = await ipd.hospital('WE');
    const a = await admit(c);
    const write = async (doctorId: string, quantity: number, admissionId = a.id) =>
      (
        await post(`admissions/${admissionId}/tally`, c.nurse, {
          date: today(),
          kind: 'VISIT',
          doctorId,
          quantity,
          idempotencyKey: key(),
        }).expect(201)
      ).body.id as string;
    expect(await count('visit-fees', c.admin)).toBe(0);
    await write(c.doctorId, 2);
    await write(c.doctorId, 1);
    const second = await write(c.doctor2Id, 1);
    // a cancelled or discharged admission takes no signature, so its visits do not wait
    const cancelled = await admit(c, 0, null);
    await write(c.doctorId, 5, cancelled.id);
    await post(`admissions/${cancelled.id}/cancel`, c.admin, { reason: 'In error' }).expect(200);
    const discharged = await admit(c, 0, null);
    await write(c.doctorId, 9, discharged.id);
    await owner.ipdAdmission.update({
      where: { id: discharged.id },
      data: { status: 'DISCHARGED' },
    });
    // and one of the other branch, which the main branch never counts
    const east = await eastSide(c);
    const eastNurse = await kit.person(c.h, 'eastnurse', [c.h.east], {
      permissions: ['ipd.admissions.read', 'ipd.tally.write'],
      scope: 'BRANCH',
    });
    await post(`admissions/${east.admissionId}/tally`, eastNurse.token(c.h.east), {
      date: today(),
      kind: 'VISIT',
      doctorId: c.doctorId,
      quantity: 7,
      idempotencyKey: key(),
    }).expect(201);
    expect(await count('visit-fees', east.admin)).toBe(7);
    expect(await dashboard(east.admin)).toMatchObject({ visitsWithoutFee: 7 });
    expect((await home(east.admin)).ipd.visitsWithoutFee).toBe(7);
    expect(await count('visit-fees', c.admin)).toBe(4);
    expect(await dashboard(c.admin)).toMatchObject({ visitsWithoutFee: 4 });
    expect((await home(c.admin)).ipd.visitsWithoutFee).toBe(4);

    // an entry taken back is not waiting
    await post(`tally/${second}/reverse`, c.nurse, {
      reason: 'By mistake',
      idempotencyKey: key(),
    }).expect(201);
    expect(await count('visit-fees', c.admin)).toBe(3);

    // a fee from a later day does not let them be signed; from today it does
    const later = new Date(clock.now().getTime() + 3 * 86_400_000).toISOString().slice(0, 10);
    await put(`visit-fees/${c.doctorId}`, c.admin, {
      feePaise: 50_000,
      effectiveFrom: later,
    }).expect(200);
    expect(await count('visit-fees', c.admin)).toBe(3);
    await put(`visit-fees/${c.doctorId}`, c.admin, {
      feePaise: 50_000,
      effectiveFrom: today(),
    }).expect(200);
    expect(await count('visit-fees', c.admin)).toBe(0);
    // the fee was set for this branch only
    expect(await count('visit-fees', east.admin)).toBe(7);
    for (const token of [c.reception, c.approver, c.nurse, c.doctor, c.nobody]) {
      await get('waiting/visit-fees', token).expect(403);
    }
  });

  it('leaves out the visits of a doctor whose fee IPD setup can no longer set', async () => {
    const c = await ipd.hospital('WG');
    const a = await admit(c);
    await post(`admissions/${a.id}/tally`, c.nurse, {
      date: today(),
      kind: 'VISIT',
      doctorId: c.doctor2Id,
      quantity: 2,
      idempotencyKey: key(),
    }).expect(201);
    const { userId } = await owner.doctorProfile.findUniqueOrThrow({
      where: { id: c.doctor2Id },
      select: { userId: true },
    });
    const profile = (active: boolean) =>
      owner.doctorProfile.update({ where: { id: c.doctor2Id }, data: { active } });
    const login = (isActive: boolean) =>
      owner.user.update({ where: { id: userId }, data: { isActive } });
    const membership = (isActive: boolean) =>
      owner.userBranch.updateMany({
        where: { tenantId: c.h.tenant, userId, branchId: c.h.main },
        data: { isActive },
      });

    for (const set of [profile, login, membership]) {
      expect(await count('visit-fees', c.admin)).toBe(2);
      await set(false);
      expect(await count('visit-fees', c.admin)).toBe(0);
      expect(await dashboard(c.admin)).toMatchObject({ visitsWithoutFee: 0 });
      expect((await home(c.admin)).ipd.visitsWithoutFee).toBe(0);
      // the same doctors as the fee can be set for
      await put(`visit-fees/${c.doctor2Id}`, c.admin, {
        feePaise: 50_000,
        effectiveFrom: today(),
      }).expect(404);
      await set(true);
    }
    expect(await count('visit-fees', c.admin)).toBe(2);
  });

  it('gives each person only the kinds they may act on, and nothing with the module off', async () => {
    const c = await ipd.hospital('WF');
    const a = await held(c);
    await ask(a.id, c.reception);
    expect((await home(c.nobody)).ipd).toBeNull();
    expect((await home(c.reception)).ipd).toBeNull();
    const desk = await dashboard(c.reception);
    for (const field of [
      'refundsToApprove',
      'cancellationsToApprove',
      'discountsAboveCharges',
      'visitsWithoutFee',
    ]) {
      expect(desk).not.toHaveProperty(field);
    }
    // numbers only on the Home dashboard: no IP number leaves the Inpatient screens
    expect((await home(c.admin)).ipd).toEqual({
      refundsToApprove: 1,
      cancellationsToApprove: 0,
      discountsAboveCharges: 0,
      visitsWithoutFee: 0,
    });
    // and none for who may not open an admission
    const approver = await kit.person(c.h, 'discounter', [c.h.main], {
      permissions: ['ipd.board.read', 'ipd.discounts.approve'],
      scope: 'BRANCH',
    });
    const seen = await dashboard(approver.token(c.h.main));
    expect(seen.discountsAboveCharges).toBe(0);
    expect(seen).not.toHaveProperty('discountAdmissions');
    expect(await dashboard(c.admin)).toHaveProperty('discountAdmissions');

    await owner.branchModule.updateMany({
      where: { tenantId: c.h.tenant, branchId: c.h.main, module: { code: 'IPD' } },
      data: { restrictedByHospital: true },
    });
    await get('waiting/refunds', c.admin).expect(403);
    expect((await home(c.admin)).ipd).toBeNull();
  });
});
