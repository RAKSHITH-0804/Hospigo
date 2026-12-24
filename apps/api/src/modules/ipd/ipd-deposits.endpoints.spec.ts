import type { INestApplication } from '@nestjs/common';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import { ipdKit, type IpdCast } from '../../database/ipd-test-kit';

prepareTestEnv();

// the database stamps receipts and ledger rows with its own clock, so the app clock starts at the real time
const NOW = new Date();
const todayIn = (zone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());

describe('IPD deposits (hospigo_test)', () => {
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
  const { get, post, other, otherPost, key, admit, account, deposit, opdBill } = ipd;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const take = (c: IpdCast, admissionId: string, body: object, token = c.reception) =>
    post(`admissions/${admissionId}/deposits`, token, body);

  it('adds up deposits past two thousand million paise without losing any', async () => {
    const c = await ipd.hospital('DZ');
    const a = await admit(c, 1);
    // three times the largest single deposit: more than a 32 bit number holds
    for (let i = 0; i < 3; i += 1) await take(c, a.id, deposit(1_000_000_000)).expect(201);
    const all = 3_000_000_000;
    expect(await account(c, a.id)).toMatchObject({ depositPaise: all, depositHeldPaise: all });
    const list = (await get('admissions', c.reception).expect(200)).body;
    expect(list.depositsHeldPaise).toBe(all);
    expect(list.items[0].depositPaise).toBe(all);
    const dashboard = (await get('dashboard', c.reception).expect(200)).body;
    expect(dashboard.money.depositsPaise).toBe(all);
  });

  it('gives the payment modes and the suggested amounts to who collects, and to nobody else', async () => {
    const c = await ipd.hospital('DA');
    await owner.ipdSettings.create({
      data: {
        tenantId: c.h.tenant,
        branchId: c.h.main,
        depositIpdPaise: 500_000,
        depositSurgeryPaise: 2_000_000,
      },
    });
    const options = (await get('deposit-options', c.reception).expect(200)).body;
    expect(options).toEqual({
      modes: [
        { code: 'CASH', name: 'Cash', requiresReference: false },
        { code: 'UPI', name: 'UPI', requiresReference: true },
      ],
      suggestedPaise: 500_000,
      suggestedSurgeryPaise: 2_000_000,
    });
    for (const token of [c.reader, c.nurse, c.approver, c.doctor, c.nobody]) {
      await get('deposit-options', token).expect(403);
    }
  });

  it('takes a deposit: one receipt, one payment and one ledger row of the admission, no bill', async () => {
    const c = await ipd.hospital('DB');
    const a = await admit(c, 2);
    const made = (await take(c, a.id, deposit(1_000_000)).expect(201)).body;
    expect(made.receiptNumber).toEqual(expect.any(String));

    const receipt = await owner.receipt.findUniqueOrThrow({
      where: { id: made.id },
      include: { payments: true },
    });
    expect(receipt).toMatchObject({ billId: null, admissionId: a.id, totalPaise: 1_000_000 });
    expect(receipt.payments).toHaveLength(1);
    expect(receipt.payments[0]).toMatchObject({
      billId: null,
      admissionId: a.id,
      amountPaise: 1_000_000,
      paymentModeId: c.cash,
    });
    const ledger = await owner.ledgerEntry.findMany({ where: { tenantId: c.h.tenant } });
    expect(ledger).toEqual([
      expect.objectContaining({
        billId: null,
        admissionId: a.id,
        entryType: 'PAYMENT',
        amountPaise: 1_000_000,
        paymentId: receipt.payments[0]!.id,
      }),
    ]);

    // the database stamps the deposit and its ledger row with one moment
    expect(receipt.payments[0]!.paidAt).toEqual(ledger[0]!.postedAt);
    expect(receipt.createdAt).toEqual(ledger[0]!.postedAt);

    const acc = await account(c, a.id);
    expect(acc).toMatchObject({
      depositPaise: 1_000_000,
      refundedPaise: 0,
      depositHeldPaise: 1_000_000,
      toPayPaise: acc.balancePaise - 1_000_000,
      deposits: [
        {
          id: made.id,
          receiptNumber: made.receiptNumber,
          amountPaise: 1_000_000,
          mode: 'Cash',
          referenceNo: null,
        },
      ],
    });

    const lines = await owner.auditLog.findMany({
      where: { tenantId: c.h.tenant, action: 'IPD_DEPOSIT_CREATE' },
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ entityLabel: a.ipNumber, metadata: {} });
  });

  it('takes it once for one key, even twice at the same moment, and refuses the key for anything else', async () => {
    const c = await ipd.hospital('DC');
    const a = await admit(c);
    const b = await admit(c, 0, 1);
    const body = deposit(250_000);
    const [first, second] = await Promise.all([take(c, a.id, body), take(c, a.id, body)]);
    expect([first.status, second.status]).toEqual([201, 201]);
    expect(second.body).toEqual(first.body);
    expect((await take(c, a.id, body).expect(201)).body).toEqual(first.body);
    expect(await owner.receipt.count({ where: { admissionId: a.id } })).toBe(1);

    for (const [admissionId, changed] of [
      [a.id, { ...body, amountPaise: 260_000 }],
      [a.id, { ...body, paymentModeCode: 'UPI', referenceNo: 'R1' }],
      [b.id, body],
    ] as const) {
      const res = await take(c, admissionId, changed).expect(409);
      expect(res.body).toMatchObject({ code: 'IPD_CONFLICT', reason: 'REQUEST_KEY_REUSED' });
    }
    // two different requests at once make two receipts with their own numbers
    const two = await Promise.all([take(c, b.id, deposit(100)), take(c, b.id, deposit(200))]);
    expect(two.map((r) => r.status)).toEqual([201, 201]);
    expect(new Set(two.map((r) => r.body.receiptNumber)).size).toBe(2);
  });

  it('refuses a bad amount, an unknown or switched-off mode and a missing reference', async () => {
    const c = await ipd.hospital('DD');
    const a = await admit(c);
    for (const amountPaise of [0, -1, 1.5, '100', 1_000_000_001, undefined]) {
      const res = await take(c, a.id, { ...deposit(1), amountPaise }).expect(400);
      expect(res.body).toMatchObject({ code: 'IPD_INVALID', field: 'amountPaise' });
    }
    await take(c, a.id, { ...deposit(100), note: 'x' }).expect(400);
    await take(c, a.id, { ...deposit(100), idempotencyKey: 'short' }).expect(400);
    const unknown = await take(c, a.id, deposit(100, { paymentModeCode: 'CHEQUE' })).expect(400);
    expect(unknown.body.reason).toBe('PAYMENT_MODE_NOT_AVAILABLE');
    const noRef = await take(c, a.id, deposit(100, { paymentModeCode: 'UPI' })).expect(400);
    expect(noRef.body.reason).toBe('REFERENCE_REQUIRED');
    await take(c, a.id, deposit(100, { paymentModeCode: 'UPI', referenceNo: '  ' })).expect(400);
    const upi = await take(
      c,
      a.id,
      deposit(100, { paymentModeCode: 'UPI', referenceNo: 'TXN 991' }),
    ).expect(201);
    expect(
      (await owner.payment.findFirstOrThrow({ where: { receiptId: upi.body.id } })).referenceNo,
    ).toBe('TXN 991');
    await owner.paymentMode.update({ where: { id: c.cash }, data: { active: false } });
    await take(c, a.id, deposit(100)).expect(400);
    expect(await owner.receipt.count({ where: { admissionId: a.id } })).toBe(1);
  });

  it('needs the collect right, the branch of the admission and the hospital', async () => {
    const c = await ipd.hospital('DE');
    const stranger = await ipd.hospital('DF');
    const a = await admit(c);
    for (const token of [c.reader, c.nurse, c.approver, c.doctor, c.nobody]) {
      await take(c, a.id, deposit(100), token).expect(403);
    }
    await take(c, a.id, deposit(100), '').expect(401);
    await take(c, a.id, deposit(100), c.receptionEast).expect(404);
    await take(c, a.id, deposit(100), stranger.reception).expect(404);
    await take(c, 'no-such-admission', deposit(100)).expect(404);
    expect(await owner.receipt.count({ where: { tenantId: c.h.tenant } })).toBe(0);
  });

  it('takes nothing on an admission that is over or while discounts are above the charges', async () => {
    const c = await ipd.hospital('DG');
    const a = await admit(c);
    const b = await admit(c, 0, 1);
    const made = (await take(c, a.id, deposit(5_000)).expect(201)).body;
    await owner.ipdAdmission.update({ where: { id: a.id }, data: { status: 'DISCHARGED' } });
    const over = await take(c, a.id, deposit(100)).expect(409);
    expect(over.body.reason).toBe('ADMISSION_CLOSED');
    // the request that was already stored still answers
    const again = await owner.receipt.findUniqueOrThrow({ where: { id: made.id } });
    await take(c, a.id, deposit(5_000, { idempotencyKey: again.idempotencyKey })).expect(201);

    await owner.ipdDiscount.create({
      data: {
        tenantId: c.h.tenant,
        branchId: c.h.main,
        admissionId: b.id,
        entryType: 'DISCOUNT',
        amountPaise: 1_000,
        reason: 'Hardship',
        idempotencyKey: key(),
        approvedBy: c.adminId,
        createdAt: clock.now(),
      },
    });
    const flagged = await take(c, b.id, deposit(100)).expect(409);
    expect(flagged.body.reason).toBe('DISCOUNT_ABOVE_CHARGES');
  });

  it('prints the receipt of a deposit for who collects, in this branch only', async () => {
    const c = await ipd.hospital('DH');
    const stranger = await ipd.hospital('DI');
    const a = await admit(c);
    await owner.ipdAdmission.update({
      where: { id: a.id },
      data: { attenderName: 'Suresh Kumar', attenderRelation: 'Son' },
    });
    const made = (await take(c, a.id, deposit(1_234_500)).expect(201)).body;
    const slip = (await get(`receipts/${made.id}/print`, c.reception).expect(200)).body;
    expect(slip).toMatchObject({
      receiptNumber: made.receiptNumber,
      amountPaise: 1_234_500,
      modes: [{ name: 'Cash', referenceNo: null }],
      ipNumber: a.ipNumber,
      attenderName: 'Suresh Kumar',
      attenderRelation: 'Son',
    });
    expect(slip.receivedBy).toContain('(');
    await get(`receipts/${made.id}/print`, c.reader).expect(403);
    await get(`receipts/${made.id}/print`, c.receptionEast).expect(404);
    await get(`receipts/${made.id}/print`, stranger.reception).expect(404);
    // one line for the one print that was allowed, on the admission
    const printed = await owner.auditLog.findMany({
      where: { tenantId: c.h.tenant, action: 'IPD_DEPOSIT_RECEIPT_PRINT', result: 'SUCCESS' },
    });
    expect(printed).toEqual([
      expect.objectContaining({ entityId: a.id, entityLabel: a.ipNumber, actionType: 'PRINT' }),
    ]);
  });

  it('does not cancel an admission with deposit money, and never lets both happen at once', async () => {
    const c = await ipd.hospital('DJ');
    const a = await admit(c);
    await take(c, a.id, deposit(100)).expect(201);
    const refused = await post(`admissions/${a.id}/cancel`, c.admin, { reason: 'Error' }).expect(
      409,
    );
    expect(refused.body.reason).toBe('HAS_DEPOSIT');

    for (let round = 0; round < 3; round += 1) {
      const b = await admit(c, 0, null);
      const [paid, cancelled] = await Promise.all([
        take(c, b.id, deposit(100)),
        post(`admissions/${b.id}/cancel`, c.admin, { reason: 'Error' }),
      ]);
      const row = await owner.ipdAdmission.findUniqueOrThrow({ where: { id: b.id } });
      const receipts = await owner.receipt.count({ where: { admissionId: b.id } });
      if (row.status === 'CANCELLED') {
        expect([cancelled.status, paid.status, receipts]).toEqual([200, 409, 0]);
      } else {
        expect([cancelled.status, paid.status, receipts]).toEqual([409, 201, 1]);
      }
    }
  });

  it('shows deposits in the daily collection as their own group, and the ledger still matches', async () => {
    const c = await ipd.hospital('DK');
    const a = await admit(c);
    const reports = await kit.person(c.h, 'reports', [c.h.main], {
      scope: 'BRANCH',
      permissions: ['opd.reports.read'],
    });
    const token = reports.token(c.h.main);
    const day = todayIn('Asia/Kolkata');
    const before = (await other('/opd/reports/filters', token).expect(200)).body;
    expect(before.billTypes).toEqual(['CONSULTATION', 'INVESTIGATION']);

    const bill = await opdBill(c, a.patientId);
    await take(c, a.id, deposit(300_000)).expect(201);
    await take(c, a.id, deposit(50_000, { paymentModeCode: 'UPI', referenceNo: 'R7' })).expect(201);

    const report = (await other(`/opd/reports/daily-collection?date=${day}`, token).expect(200))
      .body;
    expect(report.totals.collectedPaise).toBe(bill.totalPaise + 350_000);
    expect(report.ledger).toEqual({
      paymentPaise: bill.totalPaise + 350_000,
      refundPaise: 0,
      matches: true,
    });
    const groups = Object.fromEntries(
      report.byBillType.map((r: { key: string; name: string; collectedPaise: number }) => [
        r.key,
        [r.name, r.collectedPaise],
      ]),
    );
    expect(groups).toEqual({
      CONSULTATION: ['CONSULTATION', bill.totalPaise],
      IPD_DEPOSIT: ['IPD deposit', 350_000],
    });
    // a deposit has no doctor or department
    const perDoctor = report.byDoctor.reduce(
      (s: number, r: { collectedPaise: number }) => s + r.collectedPaise,
      0,
    );
    expect(perDoctor).toBe(bill.totalPaise);
    expect(report.counts.bills).toBe(1);

    const filters = (await other('/opd/reports/filters', token).expect(200)).body;
    expect(filters.billTypes).toEqual(['CONSULTATION', 'INVESTIGATION', 'IPD_DEPOSIT']);
    const only = (
      await other(`/opd/reports/daily-collection?date=${day}&billType=IPD_DEPOSIT`, token).expect(
        200,
      )
    ).body;
    expect(only.totals.collectedPaise).toBe(350_000);
    expect(only.counts.bills).toBe(0);
    expect(only.byMode.map((r: { key: string }) => r.key).sort()).toEqual(['CASH', 'UPI']);
    const bills = (
      await other(`/opd/reports/daily-collection?date=${day}&billType=CONSULTATION`, token).expect(
        200,
      )
    ).body;
    expect(bills.totals.collectedPaise).toBe(bill.totalPaise);

    const csv = (await other(`/opd/reports/daily-collection.csv?date=${day}`, token).expect(200))
      .text;
    expect(csv).toContain('BILL_TYPE,IPD_DEPOSIT,IPD deposit,2,0,3500.00,0.00,3500.00');
  });

  it('never shows inpatient money on the OPD refund screens or counts it as an OPD approval', async () => {
    const c = await ipd.hospital('DL');
    const a = await admit(c);
    const bill = await opdBill(c, a.patientId);
    await take(c, a.id, deposit(100_000)).expect(201);
    const request = await owner.refundRequest.create({
      data: {
        tenantId: c.h.tenant,
        branchId: c.h.main,
        admissionId: a.id,
        requestType: 'REFUND',
        amountPaise: 40_000,
        reason: 'Deposit back',
        requestedBy: c.receptionId,
        idempotencyKey: key(),
      },
    });
    await otherPost(`/opd/bills/${bill.billId}/refund-requests`, bill.desk, {
      amountPaise: 100,
      reason: 'Wrong fee',
      idempotencyKey: key(),
    }).expect(201);
    const approver = await kit.person(c.h, 'opdadmin', [c.h.main], {
      scope: 'BRANCH',
      permissions: ['opd.billing.read', 'opd.refunds.approve'],
    });
    const token = approver.token(c.h.main);

    const list = (await other('/opd/refund-requests', token).expect(200)).body;
    expect(list.total).toBe(1);
    expect(list.items[0].bill.id).toBe(bill.billId);
    expect((await other('/opd/refund-requests/pending-count', token).expect(200)).body).toEqual({
      count: 1,
    });
    await other(`/opd/refund-requests/${request.id}`, token).expect(404);
    await otherPost(`/opd/refund-requests/${request.id}/approve`, token, {}).expect(404);
    await otherPost(`/opd/refund-requests/${request.id}/reject`, token, { note: 'No' }).expect(404);
    const home = (await other('/dashboard/summary', token).expect(200)).body;
    expect(home.pendingApprovals).toBe(1);
    expect(
      (await owner.refundRequest.findUniqueOrThrow({ where: { id: request.id } })).status,
    ).toBe('REQUESTED');
  });

  it('shows IPD deposits on the patient page to who may see charges, and to nobody else', async () => {
    const c = await ipd.hospital('DM');
    const a = await admit(c);
    const bill = await opdBill(c, a.patientId);
    const before = (await other(`/patients/${a.patientId}/overview`, bill.desk).expect(200)).body;
    expect(before.ipdDeposits).toBeUndefined();
    await take(c, a.id, deposit(75_000)).expect(201);
    const seen = (await other(`/patients/${a.patientId}/overview`, bill.desk).expect(200)).body;
    expect(seen.ipdDeposits).toEqual({ depositPaise: 75_000, refundedPaise: 0 });
    // the OPD bills and their total are as they were
    expect(seen.bills.netPaidPaise).toBe(bill.totalPaise);
    const plain = await kit.person(c.h, 'plain', [c.h.main], {
      scope: 'BRANCH',
      permissions: ['patients.registry.read', 'opd.billing.read', 'opd.visits.read'],
    });
    const hidden = (
      await other(`/patients/${a.patientId}/overview`, plain.token(c.h.main)).expect(200)
    ).body;
    expect(hidden.ipdDeposits).toBeUndefined();
  });

  it('says so when the hospital has no receipt numbers set up', async () => {
    const c = await ipd.hospital('DN');
    const a = await admit(c);
    await owner.numberSeriesSettings.deleteMany({
      where: { tenantId: c.h.tenant, series: 'RECEIPT' },
    });
    const res = await take(c, a.id, deposit(100)).expect(409);
    expect(res.body.reason).toBe('NUMBER_SERIES_NOT_CONFIGURED');
  });
  it('gives the deposit column and tile of the list to who may see charges only', async () => {
    const c = await ipd.hospital('DO');
    const a = await admit(c);
    await admit(c, 0, 1);
    await take(c, a.id, deposit(40_000)).expect(201);
    const seen = (await get('admissions?status=in', c.reception).expect(200)).body;
    expect(seen.depositsHeldPaise).toBe(40_000);
    expect(
      seen.items.map((i: { id: string; depositPaise: number }) => i.depositPaise).sort(),
    ).toEqual([0, 40_000]);
    for (const token of [c.nurse, c.doctor]) {
      const plain = (await get('admissions?status=in', token).expect(200)).body;
      expect(plain.depositsHeldPaise).toBeUndefined();
      expect(plain.items.every((i: object) => !('depositPaise' in i))).toBe(true);
    }
  });
});
