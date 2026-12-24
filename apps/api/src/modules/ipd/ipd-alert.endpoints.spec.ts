import type { INestApplication } from '@nestjs/common';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit, PER_DAY, type IpdCast } from '../../database/ipd-test-kit';

prepareTestEnv();

// the database stamps deposits with its own clock, so the app clock starts at the real time
const NOW = new Date();

describe('IPD bill alert and dashboard money (hospigo_test)', () => {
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
  const { get, post, key, admit, account, deposit } = ipd;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const alertAt = async (c: IpdCast, billAlertPaise: number) => {
    await owner.ipdSettings.upsert({
      where: { tenantId_branchId: { tenantId: c.h.tenant, branchId: c.h.main } },
      create: { tenantId: c.h.tenant, branchId: c.h.main, billAlertPaise },
      update: { billAlertPaise },
    });
  };
  const listed = async (c: IpdCast, id: string, token = c.reception) =>
    (await get('admissions?status=in', token).expect(200)).body.items.find(
      (r: { id: string }) => r.id === id,
    );
  const onBoard = async (c: IpdCast, admissionId: string, token = c.reception) =>
    (await get('bed-board', token).expect(200)).body.wards
      .flatMap((w: { beds: { occupant: { admissionId: string } | null }[] }) => w.beds)
      .map((b: { occupant: { admissionId: string } | null }) => b.occupant)
      .find((o: { admissionId: string } | null) => o?.admissionId === admissionId);
  const dashboard = async (token: string) => (await get('dashboard', token).expect(200)).body;

  it('marks an account whose charges, with the finished days not yet added, reach the amount', async () => {
    const c = await ipd.hospital('AA');
    const a = await admit(c, 2);
    // off by default: no amount, no mark
    expect(await account(c, a.id)).toMatchObject({ billAlertPaise: 0, billAlert: false });
    expect(await listed(c, a.id)).toMatchObject({ billAlert: false });

    // two finished days not yet posted; today does not count
    await alertAt(c, 2 * PER_DAY);
    for (const [amount, marked] of [
      [2 * PER_DAY, true],
      [2 * PER_DAY + 1, false],
    ] as const) {
      await alertAt(c, amount);
      expect(await account(c, a.id)).toMatchObject({ billAlertPaise: amount, billAlert: marked });
      expect((await listed(c, a.id)).billAlert).toBe(marked);
      expect((await onBoard(c, a.id)).billAlert).toBe(marked);
    }

    // once posted it is the same; a discount takes it under the amount
    await alertAt(c, 2 * PER_DAY);
    await post(`admissions/${a.id}/account/refresh`, c.reception).expect(200);
    expect((await listed(c, a.id)).billAlert).toBe(true);
    await post(`admissions/${a.id}/discounts`, c.admin, {
      amountPaise: 1,
      reason: 'Hardship',
      idempotencyKey: key(),
    }).expect(201);
    expect((await listed(c, a.id)).billAlert).toBe(false);
    expect(await account(c, a.id)).toMatchObject({ billAlert: false });
  });

  it('marks a patient who waits for a bed too', async () => {
    const c = await ipd.hospital('AE');
    const a = await admit(c, 2, null);
    await alertAt(c, 1);
    const waiting = async (token: string) =>
      (await get('bed-board', token).expect(200)).body.waiting.find(
        (w: { admissionId: string }) => w.admissionId === a.id,
      );
    expect(await waiting(c.reception)).toHaveProperty('billAlert', true);
    expect(await waiting(c.nurse)).not.toHaveProperty('billAlert');
  });

  it('shows the mark only to who may see charges', async () => {
    const c = await ipd.hospital('AB');
    const a = await admit(c, 2);
    await alertAt(c, 1);
    for (const token of [c.nurse, c.doctor]) {
      expect(await listed(c, a.id, token)).not.toHaveProperty('billAlert');
    }
    expect(await onBoard(c, a.id, c.nurse)).not.toHaveProperty('billAlert');
    expect(await onBoard(c, a.id)).toHaveProperty('billAlert', true);
    await get(`admissions/${a.id}/account`, c.nurse).expect(403);
  });

  it("gives today's deposits, refunds and discounts of the branch, and what waits, each to who acts", async () => {
    const c = await ipd.hospital('AC');
    const stranger = await ipd.hospital('AD');
    const a = await admit(c, 2);
    await post(`admissions/${a.id}/deposits`, c.reception, deposit(5_000)).expect(201);
    await post(`admissions/${a.id}/deposits`, c.reception, deposit(700)).expect(201);
    const asked = async (amountPaise: number) =>
      (
        await post(`admissions/${a.id}/refund-requests`, c.reception, {
          amountPaise,
          reason: 'Back',
          idempotencyKey: key(),
        }).expect(201)
      ).body.id as string;
    const back = await asked(1_000);
    await post(`refund-requests/${back}/approve`, c.approver, {
      lines: [{ modeCode: 'CASH', amountPaise: 1_000 }],
    }).expect(200);
    await asked(100);
    await post(`admissions/${a.id}/discounts`, c.admin, {
      amountPaise: 300,
      reason: 'Hardship',
      idempotencyKey: key(),
    }).expect(201);
    const undone = (
      await post(`admissions/${a.id}/discounts`, c.admin, {
        amountPaise: 900,
        reason: 'Hardship',
        idempotencyKey: key(),
      }).expect(201)
    ).body.id as string;
    await post(`discounts/${undone}/reverse`, c.admin, {
      reason: 'By mistake',
      idempotencyKey: key(),
    }).expect(200);
    const write = (date: string, doctorId: string) =>
      post(`admissions/${a.id}/tally`, c.nurse, {
        date,
        kind: 'VISIT',
        doctorId,
        quantity: 1,
        idempotencyKey: key(),
      }).expect(201);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(NOW);
    await write(today, c.doctorId);
    await write(today, c.doctorId);
    await write(today, c.doctor2Id);

    // a doctor who signs is given their own days, the ones the signing screen lists
    const signer = await kit.person(c.h, 'signer', [c.h.main], {
      permissions: ['ipd.board.read', 'ipd.tally.sign'],
      scope: 'BRANCH',
    });
    expect(await dashboard(signer.token(c.h.main))).toMatchObject({
      tallyDaysToSign: 2,
      tallyDaysMine: false,
    });
    await owner.doctorProfile.update({ where: { id: c.doctor2Id }, data: { userId: signer.id } });
    const mine = await dashboard(signer.token(c.h.main));
    expect(mine).toMatchObject({ tallyDaysToSign: 1, tallyDaysMine: true });
    const list = (await get('tally/unsigned', signer.token(c.h.main)).expect(200)).body;
    expect(list.days).toHaveLength(mine.tallyDaysToSign);

    const desk = await dashboard(c.reception);
    expect(desk.money).toEqual({ depositsPaise: 5_700, refundsPaise: 1_000, discountsPaise: 300 });
    expect(desk).not.toHaveProperty('refundsToApprove');
    expect(desk).not.toHaveProperty('tallyDaysToSign');
    expect(await dashboard(c.admin)).toMatchObject({
      money: desk.money,
      refundsToApprove: 1,
      // two doctors, one day each
      tallyDaysToSign: 2,
      tallyDaysMine: false,
    });
    const nurse = await dashboard(c.nurse);
    expect(nurse).not.toHaveProperty('money');
    expect(nurse).not.toHaveProperty('refundsToApprove');
    expect(nurse.tallyDaysToSign).toBe(2);
    // another hospital and the other branch count their own
    expect((await dashboard(stranger.admin)).money).toEqual({
      depositsPaise: 0,
      refundsPaise: 0,
      discountsPaise: 0,
    });
    expect((await dashboard(c.receptionEast)).money).toEqual({
      depositsPaise: 0,
      refundsPaise: 0,
      discountsPaise: 0,
    });
  });
});
