import type { INestApplication } from '@nestjs/common';
import type { Client } from 'pg';
import { FakeClock } from '../common/clock';
import { createOwnerPrisma, createPgClient } from './db-test.util';
import { bootApp, createKit, prepareTestEnv } from './hospital-test-kit';
import { ipdKit, type IpdCast } from './ipd-test-kit';

prepareTestEnv();

/**
 * Approvals step 2 in the database (20261231160000): who may do what to the new table, and the rules a request
 * keeps whoever writes it. Tried with the owner login and the application login, past every check of the API.
 */
describe('cancel requests, the rules of the database (hospigo_test)', () => {
  jest.setTimeout(180_000);

  const TABLE = 'ipd_cancel_requests';
  /** The only columns the application may write after a row is made. */
  const DECISION = ['decided_at', 'decided_by', 'decision_note', 'status'];

  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  let db: Client;
  let appDb: Client;
  let c: IpdCast;
  let other: IpdCast;
  const ipd = ipdKit(
    () => app,
    owner,
    () => kit,
    () => clock.now(),
  );
  let seq = 0;
  const rowId = () => `rawcancel-${Date.now()}-${(seq += 1)}`;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
    db = createPgClient('owner');
    appDb = createPgClient('app');
    await db.connect();
    await appDb.connect();
    c = await ipd.hospital('KA');
    other = await ipd.hospital('KB');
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

  /** One transaction under the hospital of `c`; rolled back when anything in it is refused. */
  async function tx<T>(
    client: Client,
    fn: () => Promise<T>,
    options: { isolation?: string; tenantAtCommit?: string } = {},
  ): Promise<T> {
    await client.query(`BEGIN ${options.isolation ? `ISOLATION LEVEL ${options.isolation}` : ''}`);
    try {
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
      const result = await fn();
      if (options.tenantAtCommit) {
        await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [
          options.tenantAtCommit,
        ]);
      }
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }

  type Extra = { id?: string; by?: string; branchId?: string; status?: string; decidedBy?: string };
  async function insert(client: Client, admissionId: string, extra: Extra = {}) {
    const id = extra.id ?? rowId();
    await client.query(
      `INSERT INTO ipd_cancel_requests (id, tenant_id, branch_id, admission_id, reason, status,
         requested_by, requested_at, idempotency_key, decided_by, decided_at)
       VALUES ($1, $2, $3, $4, 'why', $5, $6, now(), $1, $7, CASE WHEN $7::text IS NULL THEN NULL ELSE now() END)`,
      [
        id,
        c.h.tenant,
        extra.branchId ?? c.h.main,
        admissionId,
        extra.status ?? 'REQUESTED',
        extra.by ?? c.receptionId,
        extra.decidedBy ?? null,
      ],
    );
    return id;
  }
  const decide = (client: Client, id: string, status: string, by: string, note = 'no') =>
    client.query(
      `UPDATE ipd_cancel_requests SET status = $2::text::"IpdCancelRequestStatus", decided_by = $3,
         decided_at = now(), decision_note = CASE WHEN $2::text = 'DECLINED' THEN $4 END WHERE id = $1`,
      [id, status, by, note],
    );
  const cancel = (client: Client, admissionId: string) =>
    client.query(
      `UPDATE ipd_admissions SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2,
         cancel_reason = 'x' WHERE id = $1`,
      [admissionId, c.adminId],
    );
  const admission = async () => (await ipd.admit(c, 0, null)).id;
  /** A waiting request by reception on a new admission. */
  async function waiting() {
    const a = await admission();
    const id = await tx(appDb, () => insert(appDb, a));
    return { a, id };
  }
  const statusOf = async (id: string) =>
    (await owner.ipdCancelRequest.findUniqueOrThrow({ where: { id } })).status;

  it('gives each login exactly these rights on the table and its columns', async () => {
    const kinds = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
    const held = async (role: string) => {
      const out: string[] = [];
      for (const kind of kinds) {
        const { rows } = await db.query(`SELECT has_table_privilege($1, $2, $3) AS ok`, [
          role,
          TABLE,
          kind,
        ]);
        if (rows[0].ok) out.push(kind);
      }
      return out;
    };
    const columns = (
      await db.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY 1`,
        [TABLE],
      )
    ).rows.map((r) => r.column_name as string);
    const columnsWith = async (role: string, kind: string) => {
      const out: string[] = [];
      for (const column of columns) {
        const { rows } = await db.query(`SELECT has_column_privilege($1, $2, $3, $4) AS ok`, [
          role,
          TABLE,
          column,
          kind,
        ]);
        if (rows[0].ok) out.push(column);
      }
      return out;
    };
    expect(await held('hospigo_app')).toEqual(['SELECT', 'INSERT']);
    expect(await columnsWith('hospigo_app', 'UPDATE')).toEqual(DECISION);
    expect(await columnsWith('hospigo_app', 'SELECT')).toEqual(columns);
    expect(await columnsWith('hospigo_app', 'INSERT')).toEqual(columns);
    expect(await columnsWith('hospigo_app', 'REFERENCES')).toEqual([]);
    expect(await held('hospigo_owner')).toEqual(kinds);
    for (const role of ['hospigo_hq', 'hospigo_patient', 'hospigo_security']) {
      expect(await held(role)).toEqual([]);
      for (const kind of ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) {
        expect(await columnsWith(role, kind)).toEqual([]);
      }
    }
    // and nothing for everyone
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM pg_class cl, aclexplode(cl.relacl) a
        WHERE cl.oid = $1::regclass AND a.grantee = 0`,
      [TABLE],
    );
    expect(rows[0].n).toBe(0);
  });

  it('forces row level security, so another hospital sees and writes nothing', async () => {
    const { rows } = await db.query(
      `SELECT relrowsecurity AS on, relforcerowsecurity AS forced FROM pg_class WHERE oid = $1::regclass`,
      [TABLE],
    );
    expect(rows[0]).toEqual({ on: true, forced: true });
    const policies = await db.query(
      `SELECT policyname, roles::text AS roles, qual, with_check FROM pg_policies WHERE tablename = $1`,
      [TABLE],
    );
    expect(policies.rows).toHaveLength(1);
    expect(policies.rows[0].roles).toBe('{hospigo_app}');
    expect(policies.rows[0].qual).toContain('app.tenant_id');
    expect(policies.rows[0].with_check).toContain('app.tenant_id');

    const { a, id } = await waiting();
    await appDb.query('BEGIN');
    await appDb.query(`SELECT set_config('app.tenant_id', $1, true)`, [other.h.tenant]);
    const seen = await appDb.query(`SELECT id FROM ipd_cancel_requests WHERE id = $1`, [id]);
    const changed = await decide(appDb, id, 'DECLINED', other.adminId);
    await appDb.query('ROLLBACK');
    expect(seen.rows).toHaveLength(0);
    expect(changed.rowCount).toBe(0);
    await appDb.query('BEGIN');
    await appDb.query(`SELECT set_config('app.tenant_id', $1, true)`, [other.h.tenant]);
    await expect(insert(appDb, a)).rejects.toThrow(/row-level security|not found/);
    await appDb.query('ROLLBACK');
    expect(await statusOf(id)).toBe('REQUESTED');
  });

  describe.each(logins)('written by %s', (_name, client) => {
    it('takes no request on an admission that has ended, nor one already decided', async () => {
      const gone = await admission();
      await tx(db, () => cancel(db, gone));
      await expect(tx(client(), () => insert(client(), gone))).rejects.toThrow(/takes no cancel/);
      const left = await admission();
      await owner.ipdAdmission.update({ where: { id: left }, data: { status: 'DISCHARGED' } });
      await expect(tx(client(), () => insert(client(), left))).rejects.toThrow(/takes no cancel/);
      const live = await admission();
      await expect(
        tx(client(), () => insert(client(), live, { status: 'CLOSED', decidedBy: c.adminId })),
      ).rejects.toThrow(/starts waiting/);
      // the branch is the admission's own
      await expect(
        tx(client(), () => insert(client(), live, { branchId: c.h.east })),
      ).rejects.toThrow(/foreign key/);
    });

    it('keeps one waiting request for an admission', async () => {
      const a = await admission();
      await tx(client(), () => insert(client(), a));
      await expect(tx(client(), () => insert(client(), a, { by: c.approverId }))).rejects.toThrow(
        /one_waiting/,
      );
    });

    it('never lets the requester approve or decline', async () => {
      const { a, id } = await waiting();
      await expect(
        tx(client(), async () => {
          await decide(client(), id, 'APPROVED', c.receptionId);
          await cancel(client(), a);
        }),
      ).rejects.toThrow(/decider_chk/);
      await expect(
        tx(client(), () => decide(client(), id, 'DECLINED', c.receptionId)),
      ).rejects.toThrow(/decider_chk/);
      expect(await statusOf(id)).toBe('REQUESTED');
    });

    it('closes only a request of an ended admission, and approves only a cancelled one', async () => {
      const { a, id } = await waiting();
      await expect(tx(client(), () => decide(client(), id, 'CLOSED', c.adminId))).rejects.toThrow(
        /closed only for/,
      );
      await expect(tx(client(), () => decide(client(), id, 'APPROVED', c.adminId))).rejects.toThrow(
        /leave the admission cancelled/,
      );
      expect(await statusOf(id)).toBe('REQUESTED');
      await tx(client(), async () => {
        await decide(client(), id, 'APPROVED', c.adminId);
        await cancel(client(), a);
      });
      expect(await statusOf(id)).toBe('APPROVED');
    });

    it('lets the requester close their own request when they cancel', async () => {
      const a = await admission();
      const id = await tx(client(), () => insert(client(), a, { by: c.adminId }));
      await tx(client(), async () => {
        await cancel(client(), a);
        await decide(client(), id, 'CLOSED', c.adminId);
      });
      expect(await statusOf(id)).toBe('CLOSED');
    });

    it('never changes a decided row, and never deletes one', async () => {
      const { id } = await waiting();
      await tx(client(), () => decide(client(), id, 'DECLINED', c.adminId));
      for (const status of ['REQUESTED', 'APPROVED', 'CLOSED', 'DECLINED']) {
        await expect(
          tx(client(), () =>
            client().query(
              `UPDATE ipd_cancel_requests SET status = $2::"IpdCancelRequestStatus",
                 decided_by = decided_by WHERE id = $1`,
              [id, status],
            ),
          ),
        ).rejects.toThrow(/decided cancel request never changes/);
      }
      await expect(
        tx(client(), () => client().query(`DELETE FROM ipd_cancel_requests WHERE id = $1`, [id])),
      ).rejects.toThrow(/permission denied|append-only/);
      await expect(
        tx(client(), () => client().query(`TRUNCATE ipd_cancel_requests`)),
      ).rejects.toThrow(/permission denied|append-only/);
      expect(await statusOf(id)).toBe('DECLINED');
    });

    it('is written only in a read committed transaction', async () => {
      const a = await admission();
      for (const isolation of ['REPEATABLE READ', 'SERIALIZABLE']) {
        await expect(tx(client(), () => insert(client(), a), { isolation })).rejects.toThrow(
          /read committed/,
        );
      }
      const id = await tx(client(), () => insert(client(), a));
      await expect(
        tx(client(), () => decide(client(), id, 'DECLINED', c.adminId), {
          isolation: 'REPEATABLE READ',
        }),
      ).rejects.toThrow(/read committed/);
    });
  });

  // the owner reads past row level security, so only the application can lose sight of the row
  it('refuses a commit that can no longer read the admission', async () => {
    const { a, id } = await waiting();
    await expect(
      tx(
        appDb,
        async () => {
          await decide(appDb, id, 'APPROVED', c.adminId);
          await cancel(appDb, a);
        },
        { tenantAtCommit: other.h.tenant },
      ),
    ).rejects.toThrow(/cannot be read at commit/);
    expect(await statusOf(id)).toBe('REQUESTED');
    expect((await owner.ipdAdmission.findUniqueOrThrow({ where: { id: a } })).status).toBe(
      'ADMITTED',
    );
  });

  it('never changes what was asked: the application may not, and the owner is refused', async () => {
    const { id } = await waiting();
    for (const set of [
      `reason = 'other'`,
      `requested_by = '${c.approverId}'`,
      `requested_at = now()`,
      `idempotency_key = 'another-key'`,
    ]) {
      const sql = `UPDATE ipd_cancel_requests SET ${set} WHERE id = $1`;
      await expect(tx(appDb, () => appDb.query(sql, [id]))).rejects.toThrow(/permission denied/);
      await expect(tx(db, () => db.query(sql, [id]))).rejects.toThrow(/never changed/);
    }
  });

  it('makes an ask that meets a cancel wait for it, and then refuses it', async () => {
    const a = await admission();
    await db.query('BEGIN');
    await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
    await cancel(db, a);
    const asking = tx(appDb, () => insert(appDb, a)).then(
      () => 'made',
      (error: Error) => error.message,
    );
    const first = await Promise.race([
      asking,
      new Promise<string>((r) => setTimeout(() => r('waiting'), 500)),
    ]);
    expect(first).toBe('waiting');
    await db.query('COMMIT');
    expect(await asking).toMatch(/takes no cancel/);
  });
});
