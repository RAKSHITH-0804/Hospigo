import type { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { Client } from 'pg';
import request from 'supertest';
import { FakeClock } from '../../common/clock';
import { createOwnerPrisma, createPgClient } from '../../database/db-test.util';
import { bootApp, createKit, prepareTestEnv } from '../../database/hospital-test-kit';
import type { KitHospital } from '../../database/hospital-test-kit';
import { ipdKit, type IpdCast } from '../../database/ipd-test-kit';
import { paiseToRupees } from './csv.util';

prepareTestEnv();

// payments and refunds are stamped by the database, so the app clock starts at the real time
const NOW = new Date();
const day = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(at);
const TODAY = day(NOW);
const EARLIER = new Date(NOW.getTime() - 2 * 86_400_000);

/** The three deposit numbers of the daily collection: taken, returned, and what can still be returned now. */
describe('Deposit lines of the daily collection (HTTP, hospigo_test)', () => {
  jest.setTimeout(240_000);

  const owner = createOwnerPrisma();
  const clock = new FakeClock(NOW);
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  let appDb: Client;
  const ipd = ipdKit(
    () => app,
    owner,
    () => kit,
    () => clock.now(),
  );
  const { post, key, admit, deposit } = ipd;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
    appDb = createPgClient('app');
    await appDb.connect();
  });

  afterAll(async () => {
    await appDb.end();
    await app.close();
    await owner.$disconnect();
  });

  const get = (url: string, token: string) =>
    request(app.getHttpServer())
      .get(url)
      .set({ Authorization: `Bearer ${token}` });
  const reader = async (h: KitHospital, name: string, branch: string = h.main) =>
    (
      await kit.person(h, name, [branch], { permissions: ['opd.reports.read'], scope: 'BRANCH' })
    ).token(branch);
  const report = async (token: string, date = TODAY, extra = '') =>
    (await get(`/opd/reports/daily-collection?date=${date}${extra}`, token).expect(200)).body;

  const take = (c: IpdCast, admissionId: string, amount: number) =>
    post(`admissions/${admissionId}/deposits`, c.reception, deposit(amount)).expect(201);
  const ask = (c: IpdCast, admissionId: string, amountPaise: number) =>
    post(`admissions/${admissionId}/refund-requests`, c.reception, {
      amountPaise,
      reason: 'Going home',
      idempotencyKey: key(),
    });
  /** "Deposits held" on the admissions list: the same branch, the same number as "Held now". */
  const tile = async (c: IpdCast) =>
    (await get('/ipd/admissions', c.reception).expect(200)).body.depositsHeldPaise as number;
  const giveBack = async (c: IpdCast, admissionId: string, amountPaise: number) => {
    const asked = (await ask(c, admissionId, amountPaise).expect(201)).body;
    await post(`refund-requests/${asked.id}/approve`, c.approver, {
      lines: [{ modeCode: 'CASH', amountPaise }],
    }).expect(200);
  };

  /** Moves the deposits of a hospital to an earlier day (the database itself dates them, so only the owner can). */
  async function backdate(tenantId: string) {
    await owner.$transaction(async (tx) => {
      for (const [table, column] of [
        ['payments', 'paid_at'],
        ['ledger_entries', 'posted_at'],
      ] as const) {
        await tx.$executeRawUnsafe(`ALTER TABLE ${table} DISABLE TRIGGER ${table}_refuse_update`);
        await tx.$executeRawUnsafe(
          `UPDATE ${table} SET ${column} = $1 WHERE tenant_id = $2`,
          EARLIER,
          tenantId,
        );
        await tx.$executeRawUnsafe(`ALTER TABLE ${table} ENABLE TRIGGER ${table}_refuse_update`);
      }
    });
  }

  it('taken and returned are the day, both positive; a later return makes nothing negative', async () => {
    const c = await ipd.hospital('DL');
    const books = await reader(c.h, 'books');
    const a = await admit(c, 3);
    await take(c, a.id, 100_000);
    await backdate(c.h.tenant);
    await giveBack(c, a.id, 30_000);

    expect((await report(books)).deposits).toMatchObject({
      takenPaise: 0,
      returnedPaise: 30_000,
      heldNowPaise: 70_000,
    });
    // the earlier day: what was taken then; "held now" is the same, the date does not change it
    expect((await report(books, day(EARLIER))).deposits).toMatchObject({
      takenPaise: 100_000,
      returnedPaise: 0,
      heldNowPaise: 70_000,
    });
    // a filter narrows the day's two numbers, never what is held now
    for (const extra of ['&paymentMode=UPI', '&billType=CONSULTATION']) {
      expect((await report(books, TODAY, extra)).deposits).toMatchObject({
        takenPaise: 0,
        returnedPaise: 0,
        heldNowPaise: 70_000,
      });
    }
  });

  it('holds only admissions still open, each on its own, in the branches and hospital of the report', async () => {
    const c = await ipd.hospital('DM');
    const books = await reader(c.h, 'books');
    const east = await reader(c.h, 'eastbooks', c.h.east);
    const open = await admit(c, 0, 0);
    const leaving = await admit(c, 0, 1);
    const gone = await admit(c, 0, 2);
    const waiting = await admit(c, 0, null);
    await take(c, open.id, 100_000);
    await take(c, leaving.id, 20_000);
    await take(c, gone.id, 5_000);
    // a request still waiting does not lower it: approving it is how the money goes back
    await take(c, waiting.id, 4_000);
    await ask(c, waiting.id, 4_000).expect(201);
    await owner.ipdAdmission.update({
      where: { id: leaving.id },
      data: { status: 'DISCHARGE_REQUESTED' },
    });
    await owner.ipdAdmission.update({ where: { id: gone.id }, data: { status: 'DISCHARGED' } });

    const other = await ipd.hospital('DN');
    await take(other, (await admit(other)).id, 9_000_000);

    expect((await report(books)).deposits).toMatchObject({
      takenPaise: 129_000,
      heldNowPaise: 124_000,
    });
    expect(await tile(c)).toBe(124_000);
    // the other branch's own report holds none of it, and may not ask for this branch
    expect((await report(east)).deposits).toMatchObject({ takenPaise: 0, heldNowPaise: 0 });
    await get(`/opd/reports/daily-collection?date=${TODAY}&branch=${c.h.main}`, east).expect(403);
    // who may not see the report's money sees none of the three
    await get(`/opd/reports/daily-collection?date=${TODAY}`, c.reception).expect(403);
  });

  it('counts nothing for an admission whose discounts are above its charges: no refund is possible there', async () => {
    const c = await ipd.hospital('DO');
    const books = await reader(c.h, 'books');
    const a = await admit(c);
    await take(c, a.id, 50_000);
    await owner.ipdDiscount.create({
      data: {
        tenantId: c.h.tenant,
        branchId: c.h.main,
        admissionId: a.id,
        entryType: 'DISCOUNT',
        amountPaise: 90_000_000,
        reason: 'Written by hand',
        idempotencyKey: key(),
        approvedBy: c.adminId,
        createdAt: NOW,
      },
    });
    await ask(c, a.id, 1).expect(409);
    // another admission, so that the two places agree on a number that is not zero
    await take(c, (await admit(c, 0, 1)).id, 7_000);
    expect((await report(books)).deposits).toMatchObject({
      takenPaise: 57_000,
      heldNowPaise: 7_000,
    });
    expect(await tile(c)).toBe(7_000);
  });

  it('refuses a refund above what is held, in the API and in the database', async () => {
    const c = await ipd.hospital('DP');
    const books = await reader(c.h, 'books');
    const a = await admit(c);
    await take(c, a.id, 10_000);
    await giveBack(c, a.id, 4_000);
    const { heldNowPaise } = (await report(books)).deposits;
    expect(heldNowPaise).toBe(6_000);

    const refused = await ask(c, a.id, heldNowPaise + 1).expect(409);
    expect(refused.body.reason).toBe('REFUND_ABOVE_REFUNDABLE');

    const insert = async (amount: number) => {
      await appDb.query('BEGIN');
      try {
        await appDb.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
        await appDb.query(
          `INSERT INTO refund_requests (id, tenant_id, branch_id, admission_id, request_type, amount_paise,
             reason, requested_by, idempotency_key)
           VALUES ($1, $2, $3, $4, 'REFUND', $5, 'Back', $6, $1)`,
          [key(), c.h.tenant, c.h.main, a.id, amount, c.receptionId],
        );
      } finally {
        await appDb.query('ROLLBACK');
      }
    };
    await expect(insert(heldNowPaise + 1)).rejects.toThrow(
      /more than what was paid and not yet refunded/,
    );
    await expect(insert(heldNowPaise)).resolves.toBeUndefined();
  });

  it('writes the same three numbers in the CSV and the Excel file', async () => {
    const c = await ipd.hospital('DQ');
    const books = await reader(c.h, 'books');
    const a = await admit(c);
    await take(c, a.id, 100_000);
    await giveBack(c, a.id, 25_000);

    const csv = (await get(`/opd/reports/daily-collection.csv?date=${TODAY}`, books).expect(200))
      .text;
    const rows = csv.split('\r\n').filter((r) => r.includes(',DEPOSITS,'));
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain(`,Deposits taken,,,${paiseToRupees(100_000)},,`);
    expect(rows[1]).toContain(`,Deposits returned,,,,${paiseToRupees(25_000)},`);
    expect(rows[2]).toMatch(/Deposits held now \(open admissions, as of \d{4}-\d{2}-\d{2} /);
    expect(rows[2]).toContain(`,,,,,${paiseToRupees(75_000)},`);

    const file = await get(`/opd/reports/daily-collection.xlsx?date=${TODAY}`, books)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(file.body as ExcelJS.Buffer);
    const cells = new Map<string, unknown>();
    book.getWorksheet('Summary')!.eachRow((row) => {
      const label = row.getCell(1).value;
      const name = typeof label === 'string' ? label : '';
      cells.set(name.startsWith('Deposits held now') ? 'held' : name, row.getCell(2).value);
    });
    expect([
      cells.get('Deposits taken'),
      cells.get('Deposits returned'),
      cells.get('held'),
    ]).toEqual([1000, 250, 750]);
  });
});
