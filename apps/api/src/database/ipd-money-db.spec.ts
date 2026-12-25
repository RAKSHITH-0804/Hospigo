import type { INestApplication } from '@nestjs/common';
import type { Client } from 'pg';
import { FakeClock } from '../common/clock';
import { createOwnerPrisma, createPgClient, withTenant } from './db-test.util';
import { bootApp, createKit, prepareTestEnv } from './hospital-test-kit';
import { ipdKit, type IpdCast } from './ipd-test-kit';

prepareTestEnv();

/**
 * IPD money in the shared money tables, at the database: a row belongs to one bill or one admission and can
 * never point at another one, whoever writes it; an applied deposit counts as paid; nothing is edited.
 */
describe('IPD money rules of the database (hospigo_test)', () => {
  jest.setTimeout(180_000);

  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  let db: Client;
  let appDb: Client;
  let c: IpdCast;
  /** A second mode, so a second payment on a receipt is not stopped as a repeated mode first. */
  let card: string;
  let other: IpdCast;
  const ipd = ipdKit(
    () => app,
    owner,
    () => kit,
    () => clock.now(),
  );
  let a: { id: string; patientId: string };
  let b: { id: string; patientId: string };
  let elsewhere: { id: string };
  let bill: { billId: string; totalPaise: number };
  /** The deposit of admission a: its receipt and its payment. */
  let dep: { receiptId: string; paymentId: string };
  let seq = 0;
  const id = () => `rawipd-${Date.now()}-${(seq += 1)}`;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
    db = createPgClient('owner');
    appDb = createPgClient('app');
    await db.connect();
    await appDb.connect();
    c = await ipd.hospital('MA');
    other = await ipd.hospital('MB');
    a = await ipd.admit(c);
    b = await ipd.admit(c, 0, 1);
    elsewhere = await ipd.admit(other);
    card = (
      await owner.paymentMode.create({ data: { tenantId: c.h.tenant, code: 'CARD', name: 'Card' } })
    ).id;
    bill = await ipd.opdBill(c, a.patientId);
    const made = await ipd
      .post(`admissions/${a.id}/deposits`, c.reception, ipd.deposit(100_000))
      .expect(201);
    const payment = await owner.payment.findFirstOrThrow({ where: { receiptId: made.body.id } });
    dep = { receiptId: made.body.id, paymentId: payment.id };
  });

  afterAll(async () => {
    await db.end();
    await appDb.end();
    await app.close();
    await owner.$disconnect();
  });

  /** A receipt and its payment written by hand, in one transaction (the deferred sum check holds). */
  async function money(row: {
    billId?: string | null;
    admissionId?: string | null;
    branchId?: string;
    receiptId?: string;
    amount?: number;
    mode?: string;
  }) {
    const receiptId = row.receiptId ?? id();
    const amount = row.amount ?? 500;
    const branch = row.branchId ?? c.h.main;
    await db.query('BEGIN');
    try {
      await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
      if (!row.receiptId) {
        await db.query(
          `INSERT INTO receipts (id, tenant_id, branch_id, bill_id, admission_id, receipt_number, total_paise,
             issued_by, idempotency_key)
           VALUES ($1, $2, $3, $4, $5, $1, $6, $7, $1)`,
          [
            receiptId,
            c.h.tenant,
            branch,
            row.billId ?? null,
            row.admissionId ?? null,
            amount,
            c.receptionId,
          ],
        );
      }
      await db.query(
        `INSERT INTO payments (id, tenant_id, branch_id, bill_id, admission_id, receipt_id, payment_mode_id,
           amount_paise, received_by, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $1)`,
        [
          id(),
          c.h.tenant,
          branch,
          row.billId ?? null,
          row.admissionId ?? null,
          receiptId,
          row.mode ?? c.cash,
          amount,
          c.receptionId,
        ],
      );
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  }

  const request = (admissionId: string, amount: number, extra: { branch?: string } = {}) =>
    owner.refundRequest.create({
      data: {
        tenantId: c.h.tenant,
        branchId: extra.branch ?? c.h.main,
        admissionId,
        requestType: 'REFUND',
        amountPaise: amount,
        reason: 'Back',
        requestedBy: c.receptionId,
        idempotencyKey: id(),
      },
    });

  const approve = (requestId: string) =>
    owner.refundRequest.update({
      where: { id: requestId },
      data: {
        status: 'APPROVED',
        decidedBy: c.approverId,
        decidedAt: new Date(),
        refundNumber: id(),
      },
    });

  it('keeps a receipt and a payment to exactly one bill or one admission', async () => {
    await expect(money({ billId: bill.billId, admissionId: a.id })).rejects.toThrow(/owner_chk/);
    await expect(money({})).rejects.toThrow(/bill not found/);
  });

  it('never lets money point at another admission, a bill receipt or the other way round', async () => {
    // on the deposit receipt of admission a, for admission b
    await expect(
      money({ admissionId: b.id, receiptId: dep.receiptId, mode: card }),
    ).rejects.toThrow(/payments_receipt_admission_fkey/);
    // a bill payment on a deposit receipt
    await expect(
      money({ billId: bill.billId, receiptId: dep.receiptId, mode: card }),
    ).rejects.toThrow(/payments_receipt_fkey|exceeds/);
    // a deposit payment on the receipt of a bill
    const billReceipt = await owner.receipt.findFirstOrThrow({ where: { billId: bill.billId } });
    await expect(
      money({ admissionId: a.id, receiptId: billReceipt.id, mode: card }),
    ).rejects.toThrow(/payments_receipt_admission_fkey/);
    // another hospital's admission, or the wrong branch
    await expect(money({ admissionId: elsewhere.id })).rejects.toThrow(/admission not found/);
    await expect(money({ admissionId: a.id, branchId: c.h.east })).rejects.toThrow(
      /admission branch/,
    );
  });

  it('takes no money on an admission that is over, even when the service is bypassed', async () => {
    const d = await ipd.admit(c, 0, null);
    await owner.ipdAdmission.update({ where: { id: d.id }, data: { status: 'DISCHARGED' } });
    await expect(money({ admissionId: d.id })).rejects.toThrow(/admission is over/);
  });

  it('refuses every change and removal of deposit money, also for the owner login', async () => {
    for (const sql of [
      `UPDATE payments SET amount_paise = 1 WHERE id = '${dep.paymentId}'`,
      `UPDATE receipts SET admission_id = '${b.id}' WHERE id = '${dep.receiptId}'`,
      `DELETE FROM payments WHERE id = '${dep.paymentId}'`,
      `DELETE FROM receipts WHERE id = '${dep.receiptId}'`,
      `UPDATE ledger_entries SET amount_paise = 1 WHERE payment_id = '${dep.paymentId}'`,
      `DELETE FROM ledger_entries WHERE payment_id = '${dep.paymentId}'`,
    ]) {
      await expect(db.query(sql)).rejects.toThrow(/append-only/);
    }
  });

  it('gives the application no way to write the ledger itself', async () => {
    await expect(
      withTenant(appDb, c.h.tenant, () =>
        appDb.query(
          `INSERT INTO ledger_entries (id, tenant_id, branch_id, bill_id, admission_id, entry_type, amount_paise,
             payment_id) VALUES ($1, $2, $3, $4, $5, 'DEPOSIT_APPLIED', 1, $6)`,
          [id(), c.h.tenant, c.h.main, bill.billId, a.id, dep.paymentId],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('refunds a deposit only for its own admission, within what is left', async () => {
    // another admission has no deposit: nothing to return
    await expect(request(b.id, 100)).rejects.toThrow(/more than what was paid/);
    await expect(request(a.id, 100_001)).rejects.toThrow(/more than what was paid/);
    await expect(request(a.id, 100, { branch: c.h.east })).rejects.toThrow();
    const first = await request(a.id, 70_000);
    await expect(request(a.id, 30_001)).rejects.toThrow(/open requests already cover/);
    await approve(first.id).catch(() => undefined);
    // an approval without its refunds does not commit
    expect((await owner.refundRequest.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
      'REQUESTED',
    );
    const refund = (admissionId: string, wrong: { paymentId?: string; branchId?: string } = {}) =>
      owner.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SELECT set_config('app.tenant_id', '${c.h.tenant}', true)`);
        await tx.refundRequest.update({
          where: { id: first.id },
          data: {
            status: 'APPROVED',
            decidedBy: c.approverId,
            decidedAt: new Date(),
            refundNumber: id(),
          },
        });
        await tx.refund.create({
          data: {
            tenantId: c.h.tenant,
            branchId: wrong.branchId ?? c.h.main,
            admissionId,
            requestId: first.id,
            paymentId: wrong.paymentId ?? dep.paymentId,
            paymentModeId: c.cash,
            amountPaise: 70_000,
            refundedBy: c.approverId,
          },
        });
      });
    await expect(refund(b.id)).rejects.toThrow(/money is returned only for an approved request/);
    // another admission's payment, or the other branch
    const e = await ipd.admit(c, 0, null);
    await money({ admissionId: e.id, amount: 70_000 });
    const foreign = await owner.payment.findFirstOrThrow({ where: { admissionId: e.id } });
    await expect(refund(a.id, { paymentId: foreign.id })).rejects.toThrow(/original payment mode/);
    await expect(refund(a.id, { branchId: c.h.east })).rejects.toThrow(/admission branch/);
    // and the request cannot be moved to another admission
    await expect(
      db.query(`UPDATE refund_requests SET admission_id = $1 WHERE id = $2`, [b.id, first.id]),
    ).rejects.toThrow(/cannot be edited/);
    await refund(a.id);
    const ledger = await owner.ledgerEntry.findMany({
      where: { tenantId: c.h.tenant, admissionId: a.id, entryType: 'REFUND' },
    });
    expect(ledger).toEqual([expect.objectContaining({ billId: null, amountPaise: 70_000 })]);
    await expect(request(a.id, 30_001)).rejects.toThrow(/more than what was paid/);
  });

  /** A consultation bill of 500 rupees that nothing was paid on (the reception route always takes money). */
  async function unpaidBill(patientId: string) {
    const fee = await owner.doctorFee.findFirstOrThrow({
      where: { tenantId: c.h.tenant, visitType: 'NEW' },
    });
    const visit = id();
    const billId = id();
    await db.query('BEGIN');
    await db.query(
      `INSERT INTO opd_visits (id, tenant_id, branch_id, patient_id, doctor_profile_id, visit_type, visit_date,
         created_by, updated_at) VALUES ($1, $2, $3, $4, $5, 'NEW', CURRENT_DATE, $6, now())`,
      [visit, c.h.tenant, c.h.main, patientId, c.doctorId, c.receptionId],
    );
    await db.query(
      `INSERT INTO bills (id, tenant_id, branch_id, visit_id, bill_type, bill_number, subtotal_paise, tax_paise,
         total_paise, idempotency_key, created_by)
       VALUES ($1, $2, $3, $4, 'CONSULTATION', $1, 50000, 0, 50000, $1, $5)`,
      [billId, c.h.tenant, c.h.main, visit, c.receptionId],
    );
    await db.query(
      `INSERT INTO bill_lines (id, tenant_id, bill_id, line_no, kind, doctor_fee_id, code_snapshot,
         description_snapshot, quantity, unit_price_paise, tax_rate_bp, tax_paise, line_total_paise)
       VALUES ($1, $2, $3, 1, 'CONSULTATION', $4, 'C', 'Consultation', 1, 50000, 0, 0, 50000)`,
      [id(), c.h.tenant, billId, fee.id],
    );
    await db.query('COMMIT');
    return billId;
  }

  it('counts an applied deposit as paid on its bill and as no longer refundable', async () => {
    const d = await ipd.admit(c, 0, null);
    await money({ admissionId: d.id, amount: 1_000 });
    const payment = await owner.payment.findFirstOrThrow({ where: { admissionId: d.id } });
    await db.query(`SELECT set_config('app.tenant_id', $1, false)`, [c.h.tenant]);
    const due = await unpaidBill(d.patientId);
    // the final bill (a later phase) writes this row; here the owner does, to prove the sums
    const apply = (admissionId: string, amount: number) =>
      db.query(
        `INSERT INTO ledger_entries (id, tenant_id, branch_id, bill_id, admission_id, entry_type, amount_paise,
           payment_id) VALUES ($1, $2, $3, $4, $5, 'DEPOSIT_APPLIED', $6, $7)`,
        [id(), c.h.tenant, c.h.main, due, admissionId, amount, payment.id],
      );
    // the deposit of one admission cannot be applied in the name of another
    await expect(apply(b.id, 400)).rejects.toThrow(/payment_admission_fkey/);
    await apply(d.id, 400);
    expect(await owner.bill.findUniqueOrThrow({ where: { id: due } })).toMatchObject({
      paidPaise: 400,
      paymentStatus: 'PART_PAID',
    });
    // once per payment and bill
    await expect(apply(d.id, 100)).rejects.toThrow(/ledger_entries_applied_key/);
    // what is applied counts as paid: the bill cannot be collected a second time
    await expect(money({ billId: due, amount: 49_601 })).rejects.toThrow(/exceeds/);
    await money({ billId: due, amount: 49_600 });
    expect(await owner.bill.findUniqueOrThrow({ where: { id: due } })).toMatchObject({
      paidPaise: 50_000,
      paymentStatus: 'PAID',
    });
    await db.query(`SELECT set_config('app.tenant_id', $1, false)`, [c.h.tenant]);
    await db.query(`SELECT set_config('app.tenant_id', '', false)`);
    await expect(request(d.id, 601)).rejects.toThrow(/more than what was paid/);
    await request(d.id, 600);
  });

  /** What the application writes to cancel, written by hand. */
  const CANCEL = `UPDATE ipd_admissions SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2,
    cancel_reason = 'By hand', updated_at = now() WHERE id = $1`;
  const cancelByHand = (admissionId: string) => db.query(CANCEL, [admissionId, c.receptionId]);
  const statusOf = async (admissionId: string) =>
    (await owner.ipdAdmission.findUniqueOrThrow({ where: { id: admissionId } })).status;

  it('never cancels an admission that holds deposit money, whoever writes it', async () => {
    const d = await ipd.admit(c, 0, null);
    await money({ admissionId: d.id, amount: 500 });
    await expect(cancelByHand(d.id)).rejects.toThrow(/holds deposit money/);
    await expect(
      withTenant(appDb, c.h.tenant, () => appDb.query(CANCEL, [d.id, c.receptionId])),
    ).rejects.toThrow(/holds deposit money/);
    await expect(
      owner.ipdAdmission.update({
        where: { id: d.id },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          cancelledBy: c.receptionId,
          cancelReason: 'By hand',
        },
      }),
    ).rejects.toThrow(/holds deposit money/);
    // any other change of the admission is not the guard's business
    await owner.ipdAdmission.update({ where: { id: d.id }, data: { updatedAt: new Date() } });

    const giveBack = async (amountPaise: number) => {
      const asked = await ipd
        .post(`admissions/${d.id}/refund-requests`, c.reception, {
          amountPaise,
          reason: 'Back',
          idempotencyKey: id(),
        })
        .expect(201);
      await ipd
        .post(`refund-requests/${asked.body.id}/approve`, c.approver, {
          lines: [{ modeCode: 'CASH', amountPaise }],
        })
        .expect(200);
    };
    await giveBack(499);
    // one paisa still held
    await expect(cancelByHand(d.id)).rejects.toThrow(/holds deposit money/);
    await giveBack(1);
    await cancelByHand(d.id);
    expect(await statusOf(d.id)).toBe('CANCELLED');
  });

  /** A deposit written by the application's login in a transaction that is left open. */
  async function openDeposit(admissionId: string) {
    const receiptId = id();
    await appDb.query('BEGIN');
    await appDb.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
    await appDb.query(
      `INSERT INTO receipts (id, tenant_id, branch_id, admission_id, receipt_number, total_paise, issued_by,
         idempotency_key) VALUES ($1, $2, $3, $4, $1, 500, $5, $1)`,
      [receiptId, c.h.tenant, c.h.main, admissionId, c.receptionId],
    );
    await appDb.query(
      `INSERT INTO payments (id, tenant_id, branch_id, admission_id, receipt_id, payment_mode_id, amount_paise,
         received_by, idempotency_key) VALUES ($1, $2, $3, $4, $5, $6, 500, $7, $1)`,
      [id(), c.h.tenant, c.h.main, admissionId, receiptId, c.cash, c.receptionId],
    );
  }
  /** How a statement ends, as a word; 'waiting' while it is held up by a lock. */
  const ending = (work: Promise<unknown>) =>
    work.then(
      () => 'done',
      (error: Error) => error.message,
    );
  const soFar = (work: Promise<string>) =>
    Promise.race([work, new Promise<string>((r) => setTimeout(() => r('waiting'), 700))]);

  it('makes a cancel wait for a deposit being taken at the same moment, and then refuses it', async () => {
    const d = await ipd.admit(c, 0, null);
    await openDeposit(d.id);
    const cancel = ending(cancelByHand(d.id));
    expect(await soFar(cancel)).toBe('waiting');
    await appDb.query('COMMIT');
    expect(await cancel).toMatch(/holds deposit money/);
    expect(await statusOf(d.id)).toBe('ADMITTED');
  });

  it('makes a deposit wait for a cancel at the same moment, and then refuses it', async () => {
    const d = await ipd.admit(c, 0, null);
    await db.query('BEGIN');
    await cancelByHand(d.id);
    const paid = ending(openDeposit(d.id));
    expect(await soFar(paid)).toBe('waiting');
    await db.query('COMMIT');
    expect(await paid).toMatch(/admission is over/);
    await appDb.query('ROLLBACK');
    expect(await statusOf(d.id)).toBe('CANCELLED');
    expect(await owner.payment.count({ where: { admissionId: d.id } })).toBe(0);
  });

  it('refuses a cancel from an older snapshot, which cannot see a deposit just taken', async () => {
    const d = await ipd.admit(c, 0, null);
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await db.query('SELECT 1 FROM ipd_admissions WHERE id = $1', [d.id]);
    await openDeposit(d.id);
    await appDb.query('COMMIT');
    await expect(cancelByHand(d.id)).rejects.toThrow(/read committed/);
    await db.query('ROLLBACK');
    expect(await statusOf(d.id)).toBe('ADMITTED');
  });

  it('runs the cancel guard with the rights of the table owner and a pinned search path', async () => {
    const [fn] = await owner.$queryRaw<{ definer: boolean; config: string[]; open: boolean }[]>`
      SELECT prosecdef AS definer, proconfig AS config,
             has_function_privilege('hospigo_app', oid, 'EXECUTE') AS open
        FROM pg_proc WHERE proname = 'ipd_admissions_guard_cancel'`;
    expect(fn).toEqual({
      definer: true,
      config: ['search_path=pg_catalog, public, pg_temp'],
      open: false,
    });
  });

  // The application's logins may not make temporary tables at all (function-safety-db.spec.ts). These two use the
  // owner login, which may, to prove the second protection: each function ends its search path with pg_temp.
  describe('a temporary table that wears the name of a money table', () => {
    afterEach(async () => {
      await db.query('DROP TABLE IF EXISTS pg_temp.ledger_entries, pg_temp.payments');
    });

    it('does not receive the ledger row a payment writes', async () => {
      const d = await ipd.admit(c, 0, null);
      await db.query('CREATE TEMP TABLE ledger_entries (LIKE public.ledger_entries INCLUDING ALL)');
      await money({ admissionId: d.id, amount: 700 });
      const rows = await db.query<{ fake: string; real: string }>(
        `SELECT (SELECT count(*) FROM pg_temp.ledger_entries) AS fake,
                (SELECT count(*) FROM public.ledger_entries WHERE admission_id = $1) AS real`,
        [d.id],
      );
      expect(rows.rows[0]).toEqual({ fake: '0', real: '1' });
    });

    it('does not hide a deposit from the cancel guard', async () => {
      const d = await ipd.admit(c, 0, null);
      await money({ admissionId: d.id, amount: 500 });
      await db.query('CREATE TEMP TABLE payments (LIKE public.payments)');
      await expect(cancelByHand(d.id)).rejects.toThrow(/holds deposit money/);
      expect(await statusOf(d.id)).toBe('ADMITTED');
    });
  });
});
