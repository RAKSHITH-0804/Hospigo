import type { INestApplication } from '@nestjs/common';
import type { Client } from 'pg';
import { FakeClock } from '../common/clock';
import { createOwnerPrisma, createPgClient } from './db-test.util';
import { bootApp, createKit, prepareTestEnv } from './hospital-test-kit';
import { ipdKit, type IpdCast } from './ipd-test-kit';

prepareTestEnv();

/**
 * Approvals steps 3 and 4 in the database (20261231140000 and 20261231140100): a one-person refund written
 * without the application's checks is still refused unless an Admin of the branch makes it, within the limit,
 * and ordinary requests keep the two-person rule. Tried with the owner login and the application login.
 */
describe('one-person refunds, the rules of the database (hospigo_test)', () => {
  jest.setTimeout(180_000);

  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  let db: Client;
  let appDb: Client;
  const ipd = ipdKit(
    () => app,
    owner,
    () => kit,
    () => clock.now(),
  );
  let seq = 0;
  const rowId = () => `rawdirect-${Date.now()}-${(seq += 1)}`;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
    db = createPgClient('owner');
    appDb = createPgClient('app');
    await db.connect();
    await appDb.connect();
  });

  afterAll(async () => {
    await db.end();
    await appDb.end();
    await app.close();
    await owner.$disconnect();
  });

  const logins = [
    ['the owner', () => db],
    ['the application', () => appDb],
  ] as const;

  type World = IpdCast & { adminOfMain: string; adminOfMainId: string };
  async function world(label: string): Promise<World> {
    const c = await ipd.hospital(label);
    const person = await kit.person(c.h, 'wardadmin', [c.h.main], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    return { ...c, adminOfMain: person.token(c.h.main), adminOfMainId: person.id };
  }

  /** An admission holding one cash deposit, and that payment. */
  async function held(c: World, amount = 100_000) {
    const a = await ipd.admit(c, 0, null);
    await ipd.post(`admissions/${a.id}/deposits`, c.reception, ipd.deposit(amount)).expect(201);
    const payment = await owner.payment.findFirstOrThrow({ where: { admissionId: a.id } });
    return { id: a.id, patientId: a.patientId, paymentId: payment.id };
  }

  type Held = { id: string; paymentId: string; branchId?: string };
  type Options = {
    by: string;
    amount?: number;
    /** Who the approval names; null leaves the row waiting. */
    decidedBy?: string | null;
    status?: 'APPROVED' | 'REJECTED';
    /** What goes back, when it is not the request's amount; null writes no refund. */
    refundAmount?: number | null;
    isolation?: string;
    /** Set just before COMMIT. */
    tenantAtCommit?: string;
  };

  /** A one-person refund written by hand, whole, in one transaction. Returns the request id. */
  async function direct(client: Client, c: World, a: Held, options: Options) {
    const {
      by,
      amount = 100,
      decidedBy = by,
      status = 'APPROVED',
      refundAmount = amount,
    } = options;
    const id = rowId();
    await client.query(`BEGIN ${options.isolation ? `ISOLATION LEVEL ${options.isolation}` : ''}`);
    try {
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
      await insert(client, c, a.id, id, by, amount, a.branchId);
      if (decidedBy !== null) {
        await client.query(
          status === 'APPROVED'
            ? `UPDATE refund_requests SET status = 'APPROVED', decided_by = $2, decided_at = now(),
                 refund_number = $1 WHERE id = $1`
            : `UPDATE refund_requests SET status = 'REJECTED', decided_by = $2, decided_at = now(),
                 decision_note = 'no' WHERE id = $1`,
          [id, decidedBy],
        );
        if (status === 'APPROVED' && refundAmount !== null) {
          await client.query(
            `INSERT INTO refunds (id, tenant_id, branch_id, admission_id, request_id, payment_id,
               payment_mode_id, amount_paise, refunded_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              rowId(),
              c.h.tenant,
              a.branchId ?? c.h.main,
              a.id,
              id,
              a.paymentId,
              c.cash,
              refundAmount,
              decidedBy,
            ],
          );
        }
      }
      if (options.tenantAtCommit) {
        await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [
          options.tenantAtCommit,
        ]);
      }
      await client.query('COMMIT');
      return id;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }

  const insert = (
    client: Client,
    c: World,
    admissionId: string,
    id: string,
    by: string,
    amount: number,
    branchId = c.h.main,
  ) =>
    client.query(
      `INSERT INTO refund_requests (id, tenant_id, branch_id, admission_id, request_type, amount_paise,
         reason, requested_by, idempotency_key, direct)
       VALUES ($1, $2, $3, $4, 'REFUND', $5, 'Back', $6, $1, true)`,
      [id, c.h.tenant, branchId, admissionId, amount, by],
    );

  /**
   * The other branch of the same hospital: an admission holding a deposit and an Admin of that branch, with its
   * own amount that may be refunded alone.
   */
  async function eastSide(c: World, limitPaise: number) {
    await owner.ipdSettings.create({
      data: { tenantId: c.h.tenant, branchId: c.h.east, adminRefundAloneLimitPaise: limitPaise },
    });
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
    const made = await ipd
      .post('admissions', c.receptionEast, {
        patientId: patient.id,
        source: 'OPD',
        consultantId: c.doctorId,
        reason: 'Observation',
        mlc: false,
        insured: false,
        idempotencyKey: ipd.key(),
        admittedAt: clock.now().toISOString(),
      })
      .expect(201);
    const id = made.body.id as string;
    await ipd.post(`admissions/${id}/deposits`, c.receptionEast, ipd.deposit(100_000)).expect(201);
    const payment = await owner.payment.findFirstOrThrow({ where: { admissionId: id } });
    const admin = await kit.person(c.h, 'eastadmin', [c.h.east], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    return { held: { id, paymentId: payment.id, branchId: c.h.east }, adminId: admin.id };
  }

  const rows = (admissionId: string) => owner.refundRequest.count({ where: { admissionId } });
  const ADMIN_ONLY = /only an Admin of this branch may refund alone/;

  it.each(logins)(
    'takes a whole one-person refund of an Admin, for %s login',
    async (_w, login) => {
      const c = await world(`BA${seq}`);
      const a = await held(c);
      const id = await direct(login(), c, a, { by: c.adminOfMainId, amount: 40_000 });
      expect(await owner.refundRequest.findUniqueOrThrow({ where: { id } })).toMatchObject({
        direct: true,
        status: 'APPROVED',
        decidedBy: c.adminOfMainId,
      });
    },
  );

  it.each(logins)('refuses every other person, for %s login', async (_w, login) => {
    const c = await world(`BB${seq}`);
    const a = await held(c);
    const eastAdmin = await kit.person(c.h, 'eastadmin', [c.h.east], {
      roleId: c.h.branchAdminRoleId,
      scope: 'BRANCH',
    });
    // reception, a custom role holding ipd.refunds.approve, a nurse and the Admin of another branch
    for (const by of [c.receptionId, c.approverId, c.nurseId, eastAdmin.id]) {
      await expect(direct(login(), c, a, { by })).rejects.toThrow(ADMIN_ONLY);
    }
    expect(await rows(a.id)).toBe(0);
  });

  it.each(logins)('keeps a direct row whole, for %s login', async (_w, login) => {
    const c = await world(`BC${seq}`);
    const a = await held(c);
    const by = c.adminOfMainId;
    // left waiting: nothing is kept, also when the hospital setting is changed just before the commit
    await expect(direct(login(), c, a, { by, decidedBy: null })).rejects.toThrow(
      /never left waiting/,
    );
    await expect(
      direct(login(), c, a, { by, decidedBy: null, tenantAtCommit: 'nowhere' }),
    ).rejects.toThrow(/never left waiting/);
    // decided by someone else, or declined
    await expect(direct(login(), c, a, { by, decidedBy: c.adminId })).rejects.toThrow(
      /approved by the person who made it/,
    );
    await expect(direct(login(), c, a, { by, status: 'REJECTED' })).rejects.toThrow(
      /approved by the person who made it|refund_requests_direct_chk/,
    );
    // what is counted after the lock must not be old
    for (const isolation of ['REPEATABLE READ', 'SERIALIZABLE']) {
      await expect(direct(login(), c, a, { by, isolation })).rejects.toThrow(
        /read committed transaction/,
      );
    }
    expect(await rows(a.id)).toBe(0);
  });

  it.each(logins)('holds the money equal to a direct request, for %s login', async (_w, login) => {
    const c = await world(`BJ${seq}`);
    const a = await held(c);
    const by = c.adminOfMainId;
    // more goes back than was asked, or nothing: also when the hospital setting is changed before the commit
    for (const refundAmount of [100_000, null]) {
      for (const tenantAtCommit of [undefined, 'nowhere']) {
        await expect(
          direct(login(), c, a, { by, amount: 1, refundAmount, tenantAtCommit }),
        ).rejects.toThrow(/a one-person refund must equal the sum of its refunds/);
      }
    }
    expect(await rows(a.id)).toBe(0);
  });

  it.each(logins)('holds the money of an ordinary approval, for %s login', async (_w, login) => {
    const c = await world(`BK${seq}`);
    const a = await held(c);
    const made = await ipd
      .post(`admissions/${a.id}/refund-requests`, c.reception, {
        amountPaise: 1,
        reason: 'Back',
        idempotencyKey: ipd.key(),
      })
      .expect(201);
    const id = made.body.id as string;
    // a second deposit: a request takes one refund row from each payment
    await ipd.post(`admissions/${a.id}/deposits`, c.reception, ipd.deposit(500)).expect(201);
    const second = await owner.payment.findFirstOrThrow({
      where: { admissionId: a.id, id: { not: a.paymentId } },
    });
    const client = login();
    /** Another person's approval and / or one refund row, with the hospital setting changed or not. */
    const write = async (
      approve: boolean,
      paise: number | null,
      tenantAtCommit?: string,
      paymentId = a.paymentId,
    ) => {
      await client.query('BEGIN');
      try {
        await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
        // another check of a refund row also reads the tenant: run it early, so it is not what refuses
        await client.query('SET CONSTRAINTS refunds_complete_voids_registration_fee IMMEDIATE');
        if (approve) {
          await client.query(
            `UPDATE refund_requests SET status = 'APPROVED', decided_by = $2, decided_at = now(),
               refund_number = id WHERE id = $1`,
            [id, c.adminId],
          );
        }
        if (paise !== null) {
          await client.query(
            `INSERT INTO refunds (id, tenant_id, branch_id, admission_id, request_id, payment_id,
               payment_mode_id, amount_paise, refunded_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [rowId(), c.h.tenant, c.h.main, a.id, id, paymentId, c.cash, paise, c.adminId],
          );
        }
        if (tenantAtCommit) {
          await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantAtCommit]);
        }
        await client.query('COMMIT');
      } finally {
        await client.query('ROLLBACK');
      }
    };
    // the owner reads past row level security and meets the sum; the application cannot read the request
    const REFUSED = /cannot be read at commit|must equal the sum of its refunds/;
    await expect(write(true, null, 'nowhere')).rejects.toThrow(REFUSED);
    await expect(write(true, 100_000, 'nowhere')).rejects.toThrow(REFUSED);
    await write(true, 1);
    // nor is more added to it later
    await expect(write(false, 500, 'nowhere', second.id)).rejects.toThrow(REFUSED);
    const back = await owner.refund.aggregate({
      where: { requestId: id },
      _sum: { amountPaise: true },
    });
    expect(back._sum.amountPaise).toBe(1);
  });

  it.each(logins)('keeps the two-person rule and the mark, for %s login', async (_w, login) => {
    const c = await world(`BD${seq}`);
    const a = await held(c);
    // an ordinary request of an Admin: still not theirs to decide, and never turned into a direct one
    const made = await ipd
      .post(`admissions/${a.id}/refund-requests`, c.adminOfMain, {
        amountPaise: 500,
        reason: 'Back',
        idempotencyKey: ipd.key(),
      })
      .expect(201);
    const client = login();
    const tried = async (sql: string, values: unknown[]) => {
      await client.query('BEGIN');
      try {
        await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
        await client.query(sql, values);
        await client.query('COMMIT');
      } finally {
        await client.query('ROLLBACK');
      }
    };
    await expect(
      tried(
        `UPDATE refund_requests SET status = 'APPROVED', decided_by = requested_by, decided_at = now(),
           refund_number = id WHERE id = $1`,
        [made.body.id],
      ),
    ).rejects.toThrow(/the person who asked cannot decide/);
    // the application may not write the column at all; the owner meets the trigger
    await expect(
      tried(`UPDATE refund_requests SET direct = true WHERE id = $1`, [made.body.id]),
    ).rejects.toThrow(/permission denied|cannot be edited/);
    const id = await direct(db, c, a, { by: c.adminOfMainId });
    await expect(
      tried(`UPDATE refund_requests SET direct = false WHERE id = $1`, [id]),
    ).rejects.toThrow(/permission denied|cannot be edited/);
  });

  it.each(logins)('never marks an OPD refund request direct, for %s login', async (_w, login) => {
    const c = await world(`BE${seq}`);
    const a = await held(c);
    const bill = await ipd.opdBill(c, a.patientId);
    const client = login();
    await client.query('BEGIN');
    try {
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
      await expect(
        client.query(
          `INSERT INTO refund_requests (id, tenant_id, branch_id, bill_id, visit_id, request_type,
             amount_paise, reason, requested_by, idempotency_key, direct)
           VALUES ($1, $2, $3, $4, $5, 'REFUND', 100, 'Back', $6, $1, true)`,
          [rowId(), c.h.tenant, c.h.main, bill.billId, bill.visitId, c.adminOfMainId],
        ),
      ).rejects.toThrow(/only a deposit can be refunded by one person/);
    } finally {
      await client.query('ROLLBACK');
    }
  });

  it.each(logins)('holds the branch limit, also when split, for %s login', async (_w, login) => {
    const c = await world(`BF${seq}`);
    const a = await held(c);
    const by = c.adminOfMainId;
    await ipd.put('settings/refund-limit', c.admin, { limitPaise: 1_000 }).expect(200);
    // a refund of two people is above the limit and uses none of it
    const asked = await ipd
      .post(`admissions/${a.id}/refund-requests`, c.reception, {
        amountPaise: 5_000,
        reason: 'Back',
        idempotencyKey: ipd.key(),
      })
      .expect(201);
    await ipd
      .post(`refund-requests/${asked.body.id}/approve`, c.approver, {
        lines: [{ modeCode: 'CASH', amountPaise: 5_000 }],
      })
      .expect(200);
    // each branch is judged by its own amount
    const east = await eastSide(c, 50_000);
    await direct(login(), c, east.held, { by: east.adminId, amount: 5_000 });
    const LIMIT = /above the amount that may be refunded alone/;
    await expect(direct(login(), c, a, { by, amount: 1_001 })).rejects.toThrow(LIMIT);
    await direct(login(), c, a, { by, amount: 600 });
    await expect(direct(login(), c, a, { by, amount: 401 })).rejects.toThrow(LIMIT);
    // two rows of one transaction are counted together
    const client = login();
    await client.query('BEGIN');
    try {
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
      await insert(client, c, a.id, rowId(), by, 300);
      await expect(insert(client, c, a.id, rowId(), by, 300)).rejects.toThrow(LIMIT);
    } finally {
      await client.query('ROLLBACK');
    }
    await direct(login(), c, a, { by, amount: 400 });
    // the Super Admin is not limited
    await direct(login(), c, a, { by: c.adminId, amount: 5_000 });
    // 0: never alone, but still for the Super Admin
    await ipd.put('settings/refund-limit', c.admin, { limitPaise: 0 }).expect(200);
    const b = await held(c);
    await expect(direct(login(), c, b, { by, amount: 1 })).rejects.toThrow(LIMIT);
    await direct(login(), c, b, { by: c.adminId, amount: 1 });
  });

  it('counts two connections at once one after the other, by the admission lock', async () => {
    const c = await world('BI');
    const a = await held(c);
    await ipd.put('settings/refund-limit', c.admin, { limitPaise: 1_000 }).expect(200);
    const second = createPgClient('app');
    await second.connect();
    try {
      await appDb.query('BEGIN');
      await appDb.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
      const first = rowId();
      await insert(appDb, c, a.id, first, c.adminOfMainId, 700);
      await appDb.query(
        `UPDATE refund_requests SET status = 'APPROVED', decided_by = requested_by, decided_at = now(),
           refund_number = id WHERE id = $1`,
        [first],
      );
      await appDb.query(
        `INSERT INTO refunds (id, tenant_id, branch_id, admission_id, request_id, payment_id,
           payment_mode_id, amount_paise, refunded_by) VALUES ($1, $2, $3, $4, $5, $6, $7, 700, $8)`,
        [rowId(), c.h.tenant, c.h.main, a.id, first, a.paymentId, c.cash, c.adminOfMainId],
      );
      // the other connection waits for the admission, then counts what the first one committed
      const other = direct(second, c, a, { by: c.adminOfMainId, amount: 700 });
      const refused = expect(other).rejects.toThrow(/above the amount that may be refunded alone/);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await appDb.query('COMMIT');
      await refused;
    } finally {
      await appDb.query('ROLLBACK');
      await second.end();
    }
    expect(await rows(a.id)).toBe(1);
  });

  it('asks again at the moment of deciding', async () => {
    const c = await world('BH');
    const a = await held(c);
    const id = rowId();
    await db.query('BEGIN');
    try {
      await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
      await insert(db, c, a.id, id, c.adminOfMainId, 100);
      // the role is taken off between the two writes
      await db.query(`UPDATE role_assignments SET is_active = false WHERE user_id = $1`, [
        c.adminOfMainId,
      ]);
      await expect(
        db.query(
          `UPDATE refund_requests SET status = 'APPROVED', decided_by = requested_by, decided_at = now(),
             refund_number = id WHERE id = $1`,
          [id],
        ),
      ).rejects.toThrow(ADMIN_ONLY);
    } finally {
      await db.query('ROLLBACK');
    }
  });

  /**
   * The application's rule (ipd-refund-alone.ts behind the route guard) and the database's (written inside the
   * guard functions) must say the same for every kind of role and scope.
   */
  it('agrees with the application for every role and scope', async () => {
    const c = await world('BG');
    const a = await held(c);
    const role = async (code: string) =>
      (await owner.role.findFirstOrThrow({ where: { tenantId: c.h.tenant, code } })).id;
    const approve = await owner.permission.findUniqueOrThrow({
      where: { code: 'ipd.refunds.approve' },
    });
    const admin = c.h.branchAdminRoleId;
    const both = [c.h.main, c.h.east];
    const people: Array<[string, string, boolean]> = [];
    const add = async (
      name: string,
      branches: string[],
      roleId: string,
      scope: 'HOSPITAL' | 'BRANCH',
      expected: boolean,
      after?: (userId: string) => Promise<unknown>,
    ) => {
      const person = await kit.person(c.h, `m${people.length}`, branches, { roleId, scope });
      await after?.(person.id);
      people.push([name, person.id, expected]);
    };
    await add(
      'Super Admin, whole hospital',
      [c.h.main],
      await role('SUPER_ADMIN'),
      'HOSPITAL',
      true,
    );
    await add('Admin, whole hospital', [c.h.main], admin, 'HOSPITAL', true);
    await add('Admin of this branch', [c.h.main], admin, 'BRANCH', true);
    await add('Admin of both branches', both, admin, 'BRANCH', true);
    await add('Admin of the other branch', [c.h.east], admin, 'BRANCH', false);
    await add('Admin no longer working here', [c.h.main], admin, 'BRANCH', false, (userId) =>
      owner.userBranch.updateMany({ where: { userId }, data: { isActive: false } }),
    );
    await add('Admin whose role was taken off', [c.h.main], admin, 'BRANCH', false, (userId) =>
      owner.roleAssignment.updateMany({ where: { userId }, data: { isActive: false } }),
    );
    await add('Admin switched off', [c.h.main], admin, 'BRANCH', false, (userId) =>
      owner.user.update({ where: { id: userId }, data: { isActive: false } }),
    );
    const custom = await owner.role.create({
      data: { tenantId: c.h.tenant, code: 'REFUND_DESK', name: 'Refund desk' },
    });
    await owner.rolePermission.create({
      data: { tenantId: c.h.tenant, roleId: custom.id, permissionId: approve.id },
    });
    await add('custom role with the permission', [c.h.main], custom.id, 'BRANCH', false);
    // Two roles: the custom one lets them through the route guard in this branch, the Admin one decides.
    const alsoAdminOf = (branchId: string) => async (userId: string) => {
      await owner.userBranch.createMany({
        data: [{ tenantId: c.h.tenant, userId, branchId }],
        skipDuplicates: true,
      });
      const given = await owner.roleAssignment.create({
        data: { tenantId: c.h.tenant, userId, roleId: admin, scopeType: 'BRANCH' },
      });
      await owner.roleAssignmentBranch.create({
        data: { tenantId: c.h.tenant, assignmentId: given.id, branchId },
      });
    };
    await add(
      'custom role here, Admin of the other branch',
      [c.h.main],
      custom.id,
      'BRANCH',
      false,
      alsoAdminOf(c.h.east),
    );
    await add(
      'custom role and Admin, both here',
      [c.h.main],
      custom.id,
      'BRANCH',
      true,
      alsoAdminOf(c.h.main),
    );

    const apiSays = async (userId: string) => {
      const token = kitToken(userId);
      const res = await ipd.get(`admissions/${a.id}/refund-now?amountPaise=100`, token);
      expect([200, 403]).toContain(res.status);
      return res.status === 200;
    };
    const kitToken = (userId: string) =>
      tokens.signHospitalAccess({ tenantId: c.h.tenant, userId, branchId: c.h.main });
    const { TokenService } = await import('../modules/auth/token.service');
    const tokens = app.get(TokenService);
    const dbSays = async (userId: string) => {
      await db.query('BEGIN');
      try {
        await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
        await insert(db, c, a.id, rowId(), userId, 100);
        return true;
      } catch (error) {
        expect(String(error)).toMatch(ADMIN_ONLY);
        return false;
      } finally {
        await db.query('ROLLBACK');
      }
    };
    const compare = async () => {
      const found: Array<[string, boolean, boolean]> = [];
      for (const [name, userId] of people) {
        found.push([name, await apiSays(userId), await dbSays(userId)]);
      }
      return found;
    };
    expect(await compare()).toEqual(people.map(([name, , expected]) => [name, expected, expected]));

    // the ready-made Admin role without the permission: nobody of it, though a custom role still holds it
    await owner.rolePermission.updateMany({
      where: { tenantId: c.h.tenant, roleId: admin, permissionId: approve.id },
      data: { isActive: false },
    });
    expect(await compare()).toEqual(
      people.map(([name]) => [name, name.startsWith('Super'), name.startsWith('Super')]),
    );
  });
});
