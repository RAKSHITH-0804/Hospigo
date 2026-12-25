import type { INestApplication } from '@nestjs/common';
import type { Client } from 'pg';
import { FakeClock } from '../common/clock';
import { createOwnerPrisma, createPgClient } from './db-test.util';
import { bootApp, createKit, prepareTestEnv } from './hospital-test-kit';
import { ipdKit, type IpdCast } from './ipd-test-kit';

prepareTestEnv();

/**
 * Outside doctors in the database (20261231180000 and 180100): who may do what to the three new tables, and
 * the rules that hold whoever writes: one doctor on a row, only the linked login signs, one live charge for a
 * visit, and a changed amount only by override, reversal and new charge together. Tried with the owner login
 * and the application login, past every check of the API.
 */
describe('visiting doctors, the rules of the database (hospigo_test)', () => {
  jest.setTimeout(180_000);

  const TABLES = ['ipd_visiting_doctors', 'ipd_visiting_logins', 'ipd_visit_fee_overrides'];
  /** The only columns the application may write after a row is made. */
  const CHANGEABLE: Record<string, string[]> = {
    ipd_visiting_doctors: ['active', 'updated_at', 'updated_by'],
    ipd_visiting_logins: ['active', 'ended_at', 'ended_by', 'reason'],
    ipd_visit_fee_overrides: [],
  };
  const FEE = 40_000;

  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  let db: Client;
  let appDb: Client;
  let c: IpdCast;
  let other: IpdCast;
  let doctor: string;
  let linked: string;
  let admissionId: string;
  const ipd = ipdKit(
    () => app,
    owner,
    () => kit,
    () => clock.now(),
  );
  let seq = 0;
  const rowId = (p: string) => `raw-${p}-${Date.now()}-${(seq += 1)}`;

  beforeAll(async () => {
    const booted = await bootApp(clock);
    app = booted.app;
    kit = createKit(owner, booted.tokens);
    db = createPgClient('owner');
    appDb = createPgClient('app');
    await db.connect();
    await appDb.connect();
    c = await ipd.hospital('VQ');
    other = await ipd.hospital('VR');
    admissionId = (await ipd.admit(c, 2, null)).id;
    doctor = (
      await owner.ipdVisitingDoctor.create({
        data: {
          tenantId: c.h.tenant,
          name: 'Dr. Kavya Nair',
          phone: '9876500001',
          createdBy: c.adminId,
        },
      })
    ).id;
    linked = c.nurseId;
    await owner.ipdVisitingLogin.create({
      data: {
        tenantId: c.h.tenant,
        visitingDoctorId: doctor,
        userId: linked,
        createdBy: c.adminId,
      },
    });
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

  async function tx<T>(client: Client, fn: () => Promise<T>, isolation = ''): Promise<T> {
    await client.query(`BEGIN ${isolation ? `ISOLATION LEVEL ${isolation}` : ''}`);
    try {
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [c.h.tenant]);
      const result = await fn();
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }

  const entry = async (client: Client, extra: { reverses?: string; staff?: boolean } = {}) => {
    const id = rowId('entry');
    await client.query(
      `INSERT INTO ipd_tally_entries (id, tenant_id, branch_id, admission_id, tally_date, kind,
         doctor_profile_id, visiting_doctor_id, quantity, reverses_id, reason, idempotency_key, created_by)
       VALUES ($1, $2, $3, $4, current_date - 1, 'VISIT', $5, $6, 1, $7, $8, $1, $9)`,
      [
        id,
        c.h.tenant,
        c.h.main,
        admissionId,
        extra.staff ? c.doctorId : null,
        extra.staff ? null : doctor,
        extra.reverses ?? null,
        extra.reverses ? 'why' : null,
        c.adminId,
      ],
    );
    return id;
  };
  const sign = (client: Client, entryId: string, by = linked) =>
    client.query(
      `INSERT INTO ipd_tally_signatures (id, tenant_id, branch_id, admission_id, tally_entry_id, signed_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [rowId('sig'), c.h.tenant, c.h.main, admissionId, entryId, by],
    );
  const charge = async (
    client: Client,
    entryId: string,
    paise = FEE,
    revision = 1,
    reverses: string | null = null,
  ) => {
    const id = rowId('charge');
    await client.query(
      `INSERT INTO ipd_charges (id, tenant_id, branch_id, admission_id, entry_type, kind, source,
         charge_date, quantity, unit_price_paise, amount_paise, description_snapshot, tally_entry_id,
         reverses_id, revision, idempotency_key, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5::text::ipd_charge_entry, 'CONSULTANT_VISIT', 'TALLY', current_date - 1,
         1, $6, $6, 'Visit', $7, $8, $9, $1, $10, now())`,
      [
        id,
        c.h.tenant,
        c.h.main,
        admissionId,
        reverses ? 'REVERSAL' : 'CHARGE',
        paise,
        entryId,
        reverses,
        revision,
        c.adminId,
      ],
    );
    return id;
  };
  const override = (
    client: Client,
    entryId: string,
    o: { price: number; previous: number; number?: number; replaces?: string | null },
  ) =>
    client.query(
      `INSERT INTO ipd_visit_fee_overrides (id, tenant_id, branch_id, admission_id, tally_entry_id,
         number, previous_price_paise, price_paise, reason, replaces_charge_id, idempotency_key,
         created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'why', $9, $1, $10, now())`,
      [
        rowId('fee'),
        c.h.tenant,
        c.h.main,
        admissionId,
        entryId,
        o.number ?? 1,
        o.previous,
        o.price,
        o.replaces ?? null,
        c.adminId,
      ],
    );
  /** A signed and charged visit of the outside doctor. */
  const signed = (client: Client) =>
    tx(client, async () => {
      const id = await entry(client);
      await sign(client, id);
      return { id, chargeId: await charge(client, id) };
    });

  it('gives each login exactly these rights on the new tables and their columns', async () => {
    const kinds = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
    for (const table of TABLES) {
      const held = async (role: string) => {
        const out: string[] = [];
        for (const kind of kinds) {
          const { rows } = await db.query(`SELECT has_table_privilege($1, $2, $3) AS ok`, [
            role,
            table,
            kind,
          ]);
          if (rows[0].ok) out.push(kind);
        }
        return out;
      };
      const columns = (
        await db.query(
          `SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY 1`,
          [table],
        )
      ).rows.map((r) => r.column_name as string);
      const columnsWith = async (role: string, kind: string) => {
        const out: string[] = [];
        for (const column of columns) {
          const { rows } = await db.query(`SELECT has_column_privilege($1, $2, $3, $4) AS ok`, [
            role,
            table,
            column,
            kind,
          ]);
          if (rows[0].ok) out.push(column);
        }
        return out;
      };
      expect([table, await held('hospigo_app')]).toEqual([table, ['SELECT', 'INSERT']]);
      expect(await columnsWith('hospigo_app', 'UPDATE')).toEqual(CHANGEABLE[table]);
      expect(await columnsWith('hospigo_app', 'SELECT')).toEqual(columns);
      expect(await columnsWith('hospigo_app', 'INSERT')).toEqual(columns);
      expect(await columnsWith('hospigo_app', 'REFERENCES')).toEqual([]);
      expect(await held('hospigo_owner')).toEqual(kinds);
      for (const role of ['hospigo_hq', 'hospigo_patient', 'hospigo_security']) {
        expect([table, role, await held(role)]).toEqual([table, role, []]);
        for (const kind of ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) {
          expect(await columnsWith(role, kind)).toEqual([]);
        }
      }
      const open = await db.query(
        `SELECT count(*)::int AS n FROM pg_class cl, aclexplode(cl.relacl) a
          WHERE cl.oid = $1::regclass AND a.grantee = 0`,
        [table],
      );
      expect(open.rows[0].n).toBe(0);
      const rls = await db.query(
        `SELECT relrowsecurity AS on, relforcerowsecurity AS forced FROM pg_class
          WHERE oid = $1::regclass`,
        [table],
      );
      expect(rls.rows[0]).toEqual({ on: true, forced: true });
      const policies = await db.query(
        `SELECT roles::text AS roles, qual, with_check FROM pg_policies WHERE tablename = $1`,
        [table],
      );
      expect(policies.rows).toHaveLength(1);
      expect(policies.rows[0].roles).toBe('{hospigo_app}');
      expect(policies.rows[0].qual).toContain('app.tenant_id');
      expect(policies.rows[0].with_check).toContain('app.tenant_id');
    }
  });

  it('hides the rows from another hospital and lets no one remove or rewrite them', async () => {
    await appDb.query('BEGIN');
    await appDb.query(`SELECT set_config('app.tenant_id', $1, true)`, [other.h.tenant]);
    const seen = await appDb.query(`SELECT id FROM ipd_visiting_doctors WHERE id = $1`, [doctor]);
    const changed = await appDb.query(
      `UPDATE ipd_visiting_doctors SET active = false WHERE id = $1`,
      [doctor],
    );
    await appDb.query('ROLLBACK');
    expect([seen.rows.length, changed.rowCount]).toEqual([0, 0]);
    for (const sql of [
      `UPDATE ipd_visiting_doctors SET phone = '9000000009'`,
      `UPDATE ipd_visiting_doctors SET name = 'x'`,
      `DELETE FROM ipd_visiting_doctors`,
      `UPDATE ipd_visiting_logins SET user_id = '${c.adminId}'`,
      `DELETE FROM ipd_visiting_logins`,
      `DELETE FROM ipd_visit_fee_overrides`,
    ]) {
      await expect(tx(appDb, () => appDb.query(sql))).rejects.toThrow(/permission denied/);
    }
    for (const table of TABLES) {
      await expect(tx(db, () => db.query(`TRUNCATE ${table} CASCADE`))).rejects.toThrow();
    }
  });

  it('keeps one active link for a login and for a doctor, and never reopens an ended one', async () => {
    const second = await owner.ipdVisitingDoctor.create({
      data: { tenantId: c.h.tenant, name: 'Second', phone: '9876500002', createdBy: c.adminId },
    });
    const link = (visitingDoctorId: string, userId: string) =>
      owner.ipdVisitingLogin.create({
        data: { tenantId: c.h.tenant, visitingDoctorId, userId, createdBy: c.adminId },
      });
    await expect(link(second.id, linked)).rejects.toThrow(/Unique/);
    await expect(link(doctor, c.receptionId)).rejects.toThrow(/Unique/);
    const made = await link(second.id, c.receptionId);
    await owner.ipdVisitingLogin.update({
      where: { id: made.id },
      data: { active: false, endedBy: c.adminId, endedAt: new Date(), reason: 'left' },
    });
    await expect(
      owner.ipdVisitingLogin.update({
        where: { id: made.id },
        data: { active: true, endedBy: null, endedAt: null, reason: null },
      }),
    ).rejects.toThrow(/never changes/);
    await expect(
      owner.ipdVisitingDoctor.create({
        data: { tenantId: c.h.tenant, name: 'Again', phone: '9876500002', createdBy: c.adminId },
      }),
    ).rejects.toThrow(/Unique/);
  });

  it('names exactly one doctor on an admission, a tally line and a visit fee', async () => {
    for (const set of [
      `UPDATE ipd_admissions SET visiting_consultant_id = '${doctor}' WHERE id = '${admissionId}'`,
      `UPDATE ipd_admissions SET consultant_id = NULL WHERE id = '${admissionId}'`,
    ]) {
      await expect(tx(db, () => db.query(set))).rejects.toThrow(/ipd_admissions_consultant_chk/);
    }
    for (const [staff, outside] of [
      [c.doctorId, doctor],
      [null, null],
    ]) {
      await expect(
        owner.ipdDoctorVisitFee.create({
          data: {
            tenantId: c.h.tenant,
            branchId: c.h.main,
            doctorProfileId: staff,
            visitingDoctorId: outside,
            feePaise: 1,
            effectiveFrom: new Date(),
            createdBy: c.adminId,
          },
        }),
      ).rejects.toThrow(/doctor_chk|check/i);
    }
  });

  describe.each(logins)('written by %s', (_name, client) => {
    it('lets only the linked, active login sign an outside doctor, and only his lines', async () => {
      const attempt = (by: string, staff = false) =>
        tx(client(), async () => {
          const id = await entry(client(), { staff });
          await sign(client(), id, by);
          await charge(client(), id);
        });
      await attempt(linked);
      await expect(attempt(c.adminId)).rejects.toThrow(/own entries/);
      await expect(attempt(c.doctorUserId)).rejects.toThrow(/own entries/);
      await expect(attempt(linked, true)).rejects.toThrow(/own entries/);
      await attempt(c.doctorUserId, true);
      for (const [off, on] of [
        [
          `UPDATE ipd_visiting_doctors SET active = false WHERE id = '${doctor}'`,
          `UPDATE ipd_visiting_doctors SET active = true WHERE id = '${doctor}'`,
        ],
        [
          `UPDATE users SET is_active = false WHERE id = '${linked}'`,
          `UPDATE users SET is_active = true WHERE id = '${linked}'`,
        ],
      ]) {
        await db.query(off!);
        await expect(attempt(linked)).rejects.toThrow(/own entries/);
        await db.query(on!);
      }
    });

    it('keeps a signature and its charge together, one live charge for a visit', async () => {
      const visit = await signed(client());
      // a second live charge, at the next revision or not
      for (const revision of [1, 2]) {
        await expect(tx(client(), () => charge(client(), visit.id, FEE, revision))).rejects.toThrow(
          /one charge at a time/,
        );
      }
      // reversed without a take back or an override
      await expect(
        tx(client(), () => charge(client(), visit.id, FEE, 1, visit.chargeId)),
      ).rejects.toThrow(/signed reversal/);
    });

    it('changes a signed amount only by override, reversal and new charge together', async () => {
      const visit = await signed(client());
      const change = { price: 50_000, previous: FEE, replaces: visit.chargeId };
      // an override alone can never strip the charge off, nor a reversal without the new charge
      await expect(tx(client(), () => override(client(), visit.id, change))).rejects.toThrow(
        /replaces the charge it names/,
      );
      await expect(
        tx(client(), async () => {
          await override(client(), visit.id, change);
          await charge(client(), visit.id, FEE, 1, visit.chargeId);
        }),
      ).rejects.toThrow(/replaces the charge it names/);
      // the new charge at another amount
      await expect(
        tx(client(), async () => {
          await override(client(), visit.id, change);
          await charge(client(), visit.id, FEE, 1, visit.chargeId);
          await charge(client(), visit.id, 60_000, 2);
        }),
      ).rejects.toThrow(/changed amount/);
      // a stale override: the wrong previous amount, a number out of order, no charge named
      for (const bad of [
        { ...change, previous: 1 },
        { ...change, number: 2 },
        { ...change, replaces: null },
      ]) {
        await expect(tx(client(), () => override(client(), visit.id, bad))).rejects.toThrow(
          /live charge|numbered in order/,
        );
      }
      await tx(client(), async () => {
        await override(client(), visit.id, change);
        await charge(client(), visit.id, FEE, 1, visit.chargeId);
        await charge(client(), visit.id, 50_000, 2);
      });
      // the charge already replaced is not named again
      await expect(
        tx(client(), () =>
          override(client(), visit.id, { ...change, number: 2, previous: 50_000, price: 1 }),
        ),
      ).rejects.toThrow(/live charge/);
      // a signed take back still takes the standing charge off, and then nothing is charged again
      const standing = (
        await db.query(`SELECT id FROM ipd_charges WHERE tally_entry_id = $1 AND revision = 2`, [
          visit.id,
        ])
      ).rows[0].id as string;
      await tx(client(), async () => {
        const back = await entry(client(), { reverses: visit.id });
        await sign(client(), back);
        await charge(client(), visit.id, 50_000, 2, standing);
      });
      await expect(tx(client(), () => charge(client(), visit.id, 50_000, 3))).rejects.toThrow(
        /only for a changed amount/,
      );
    });

    it('posts an unsigned visit at the changed amount, and changes outside visits only', async () => {
      const id = await tx(client(), () => entry(client()));
      await tx(client(), () => override(client(), id, { price: 10_000, previous: FEE }));
      await expect(
        tx(client(), async () => {
          await sign(client(), id);
          await charge(client(), id, FEE);
        }),
      ).rejects.toThrow(/changed amount/);
      await tx(client(), async () => {
        await sign(client(), id);
        await charge(client(), id, 10_000);
      });
      const staff = await tx(client(), () => entry(client(), { staff: true }));
      await expect(
        tx(client(), () => override(client(), staff, { price: 1, previous: FEE })),
      ).rejects.toThrow(/outside doctor/);
      const gone = await tx(client(), () => entry(client()));
      await tx(client(), () => entry(client(), { reverses: gone }));
      await expect(
        tx(client(), () => override(client(), gone, { price: 1, previous: FEE })),
      ).rejects.toThrow(/taken back/);
    });

    it('refuses a stricter isolation level for an amount change', async () => {
      const id = await tx(client(), () => entry(client()));
      await expect(
        tx(client(), () => override(client(), id, { price: 1, previous: FEE }), 'REPEATABLE READ'),
      ).rejects.toThrow(/read committed/);
    });
  });
});
