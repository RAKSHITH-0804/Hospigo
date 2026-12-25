import type { INestApplication } from '@nestjs/common';
import pg, { type Client } from 'pg';
import { FakeClock } from '../common/clock';
import { createOwnerPrisma, createPgClient } from './db-test.util';
import { bootApp, createKit, prepareTestEnv } from './hospital-test-kit';
import { ipdKit, type IpdCast } from './ipd-test-kit';
import { testDbName } from './test-db-name';

prepareTestEnv();

/**
 * Two rules of the shared money tables that had no test (money guards, step 4): a refund request of an admission
 * and its refunds must agree at commit, and no login may write the ledger itself.
 */
describe('IPD refund and ledger rules of the database (hospigo_test)', () => {
  jest.setTimeout(180_000);

  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  let db: Client;
  let appDb: Client;
  let c: IpdCast;
  const ipd = ipdKit(
    () => app,
    owner,
    () => kit,
    () => clock.now(),
  );
  /** An admission holding a deposit, and a paid OPD bill of the same patient. */
  let a: { id: string; patientId: string };
  let bill: { billId: string };
  let depositPaymentId: string;
  let seq = 0;
  const id = () => `rawrefund-${Date.now()}-${(seq += 1)}`;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
    db = createPgClient('owner');
    appDb = createPgClient('app');
    await db.connect();
    await appDb.connect();
    c = await ipd.hospital('RR');
    a = await ipd.admit(c);
    bill = await ipd.opdBill(c, a.patientId);
    const made = await ipd
      .post(`admissions/${a.id}/deposits`, c.reception, ipd.deposit(100_000))
      .expect(201);
    depositPaymentId = (
      await owner.payment.findFirstOrThrow({ where: { receiptId: made.body.id } })
    ).id;
  });

  afterAll(async () => {
    await db.end();
    await appDb.end();
    await app.close();
    await owner.$disconnect();
  });

  /** A cash deposit written by hand: its receipt and payment in one transaction. */
  async function money(admissionId: string, amount: number) {
    const receiptId = id();
    await db.query('BEGIN');
    try {
      await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
      await db.query(
        `INSERT INTO receipts (id, tenant_id, branch_id, admission_id, receipt_number, total_paise, issued_by,
           idempotency_key) VALUES ($1, $2, $3, $4, $1, $5, $6, $1)`,
        [receiptId, c.h.tenant, c.h.main, admissionId, amount, c.receptionId],
      );
      await db.query(
        `INSERT INTO payments (id, tenant_id, branch_id, admission_id, receipt_id, payment_mode_id, amount_paise,
           received_by, idempotency_key) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $1)`,
        [id(), c.h.tenant, c.h.main, admissionId, receiptId, c.cash, amount, c.receptionId],
      );
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  }

  const request = (admissionId: string, amount: number) =>
    owner.refundRequest.create({
      data: {
        tenantId: c.h.tenant,
        branchId: c.h.main,
        admissionId,
        requestType: 'REFUND',
        amountPaise: amount,
        reason: 'Back',
        requestedBy: c.receptionId,
        idempotencyKey: id(),
      },
    });

  describe('an approved refund request of an admission equals its refunds, at commit', () => {
    /**
     * An admission holding two cash deposits of 1000 paise, and a request to give 600 back. `decide` writes,
     * in one transaction, the approval (unless asked not to) and then the refunds given.
     */
    async function asked() {
      const d = await ipd.admit(c, 0, null);
      await money(d.id, 1_000);
      await money(d.id, 1_000);
      const payments = await owner.payment.findMany({
        where: { admissionId: d.id },
        orderBy: { id: 'asc' },
      });
      const made = await request(d.id, 600);
      return { id: made.id, admissionId: d.id, payments: payments.map((p) => p.id) };
    }
    type Refund = { paymentId: string; amount: number; billId?: string };
    async function decide(
      client: Client,
      r: { id: string; admissionId: string },
      refunds: Refund[],
      approve = true,
    ) {
      await client.query('BEGIN');
      try {
        await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
        if (approve) {
          await client.query(
            `UPDATE refund_requests SET status = 'APPROVED', decided_by = $2, decided_at = now(),
               refund_number = $3 WHERE id = $1`,
            [r.id, c.approverId, id()],
          );
        }
        for (const one of refunds) {
          await client.query(
            `INSERT INTO refunds (id, tenant_id, branch_id, bill_id, admission_id, request_id, payment_id,
               payment_mode_id, amount_paise, refunded_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              id(),
              c.h.tenant,
              c.h.main,
              one.billId ?? null,
              one.billId ? null : r.admissionId,
              r.id,
              one.paymentId,
              c.cash,
              one.amount,
              c.approverId,
            ],
          );
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
    const logins = [
      ['the owner', () => db],
      ['the application', () => appDb],
    ] as const;
    const statusOfRequest = async (requestId: string) =>
      (await owner.refundRequest.findUniqueOrThrow({ where: { id: requestId } })).status;
    const refundsOf = (requestId: string) => owner.refund.count({ where: { requestId } });

    it.each(logins)('refuses an approval with no refunds, for %s login', async (_who, client) => {
      const r = await asked();
      await expect(decide(client(), r, [])).rejects.toThrow(
        /an approved request must equal the sum of its refunds/,
      );
      expect(await statusOfRequest(r.id)).toBe('REQUESTED');
    });

    it.each(logins)(
      'refuses refunds that add to less or to more, for %s login',
      async (_w, client) => {
        const r = await asked();
        for (const amount of [599, 601]) {
          await expect(
            decide(client(), r, [{ paymentId: r.payments[0]!, amount }]),
          ).rejects.toThrow(/an approved request must equal the sum of its refunds/);
        }
        expect([await statusOfRequest(r.id), await refundsOf(r.id)]).toEqual(['REQUESTED', 0]);
      },
    );

    it('refuses a second refund added later, although money is still held', async () => {
      const r = await asked();
      await decide(db, r, [{ paymentId: r.payments[0]!, amount: 600 }]);
      await expect(
        decide(db, r, [{ paymentId: r.payments[1]!, amount: 100 }], false),
      ).rejects.toThrow(/an approved request must equal the sum of its refunds/);
      expect(await refundsOf(r.id)).toBe(1);
    });

    it('refuses a refund on a request still waiting, and a bill refund on an admission request', async () => {
      const r = await asked();
      await expect(
        decide(db, r, [{ paymentId: r.payments[0]!, amount: 600 }], false),
      ).rejects.toThrow(/money is returned only for an approved request/);
      const paid = await owner.payment.findFirstOrThrow({ where: { billId: bill.billId } });
      await expect(
        decide(db, r, [{ paymentId: paid.id, amount: 600, billId: bill.billId }]),
      ).rejects.toThrow(/money is returned only for an approved request/);
      expect([await statusOfRequest(r.id), await refundsOf(r.id)]).toEqual(['REQUESTED', 0]);
    });
  });

  it('lets no login write the ledger, and no other login read it', async () => {
    const roles = ['hospigo_app', 'hospigo_hq', 'hospigo_patient', 'hospigo_security', 'public'];
    for (const role of roles) {
      const { rows } = await db.query<{ writes: boolean; reads: boolean }>(
        `SELECT has_any_column_privilege($1, 'ledger_entries', 'INSERT, UPDATE')
                  OR has_table_privilege($1, 'ledger_entries', 'DELETE, TRUNCATE') AS writes,
                has_any_column_privilege($1, 'ledger_entries', 'SELECT') AS reads`,
        [role],
      );
      expect({ role, ...rows[0] }).toEqual({ role, writes: false, reads: role === 'hospigo_app' });
    }
    // and in fact: the patient login and the HQ login are turned away
    const patientUrl = new URL(process.env.DATABASE_URL_PATIENT as string);
    patientUrl.pathname = `/${testDbName()}`;
    for (const login of [new pg.Client(patientUrl.toString()), createPgClient('hq')]) {
      await login.connect();
      try {
        await expect(
          login.query(
            `INSERT INTO ledger_entries (id, tenant_id, branch_id, admission_id, entry_type, amount_paise,
               payment_id) VALUES ($1, $2, $3, $4, 'DEPOSIT_APPLIED', 1, $5)`,
            [id(), c.h.tenant, c.h.main, a.id, depositPaymentId],
          ),
        ).rejects.toThrow(/permission denied/);
      } finally {
        await login.end();
      }
    }
  });
});
