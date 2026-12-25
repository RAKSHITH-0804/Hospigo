import type { INestApplication } from '@nestjs/common';
import type { Client } from 'pg';
import { FakeClock } from '../common/clock';
import { createOwnerPrisma, createPgClient } from './db-test.util';
import { bootApp, createKit, prepareTestEnv } from './hospital-test-kit';
import { ipdKit, type IpdCast } from './ipd-test-kit';

prepareTestEnv();

/**
 * Inpatient orders in the database (20261231170100): who may do what to the new table, and the rules an order
 * keeps whoever writes it. Tried with the owner login and the application login, past every check of the API.
 */
describe('inpatient orders, the rules of the database (hospigo_test)', () => {
  jest.setTimeout(180_000);

  const TABLE = 'ipd_orders';
  /** The only columns the application may write after a row is made. */
  const CHANGEABLE = [
    'cancel_reason',
    'cancelled_at',
    'cancelled_by',
    'done_at',
    'done_by',
    'status',
  ];
  const PRICE = 30_000;

  const owner = createOwnerPrisma();
  const clock = new FakeClock(new Date());
  let app: INestApplication;
  let kit: ReturnType<typeof createKit>;
  let db: Client;
  let appDb: Client;
  let c: IpdCast;
  let other: IpdCast;
  let lab: string;
  let scan: string;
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
    c = await ipd.hospital('OQ');
    other = await ipd.hospital('OR');
    const item = async (code: string, name: string, category: 'LAB' | 'RADIOLOGY') =>
      (
        await owner.chargeItem.create({
          data: {
            tenantId: c.h.tenant,
            code,
            name,
            kind: 'INVESTIGATION',
            category,
            ...(category === 'RADIOLOGY' ? { modality: 'XRAY' } : {}),
          },
        })
      ).id;
    lab = await item('CBC', 'Complete blood count', 'LAB');
    scan = await item('XR1', 'X-ray chest PA view', 'RADIOLOGY');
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

  type Admission = { id: string; patientId: string };
  const admission = async (): Promise<Admission> => ipd.admit(c, 0, null);

  type Parts = {
    item?: string;
    price?: number;
    patientId?: string;
    visitStatus?: string;
    skipOrder?: boolean;
    charge?: number | null;
    study?: boolean;
  };
  type Made = { visitId: string; testId: string; orderId: string; studyId: string };

  /** Writes what the API writes, one row at a time, so that a part can be left out or made wrong. */
  async function write(client: Client, a: Admission, parts: Parts = {}): Promise<Made> {
    const item = parts.item ?? lab;
    const price = parts.price ?? PRICE;
    const made = {
      visitId: rowId('visit'),
      testId: rowId('test'),
      orderId: rowId('order'),
      studyId: rowId('study'),
    };
    await client.query(
      `INSERT INTO opd_visits (id, tenant_id, branch_id, patient_id, doctor_profile_id, visit_type,
         visit_date, status, completed_at, created_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'SCAN_ORDER', current_date, 'COMPLETED', now(), $6, now())`,
      [made.visitId, c.h.tenant, c.h.main, parts.patientId ?? a.patientId, c.doctorId, c.adminId],
    );
    await client.query(
      `INSERT INTO investigation_orders (id, tenant_id, branch_id, visit_id, doctor_profile_id,
         charge_item_id, code_snapshot, name_snapshot, status, ordered_by)
       SELECT $1, $2, $3, $4, $5, id, code, name, 'ON_ADMISSION', $7 FROM charge_items WHERE id = $6`,
      [made.testId, c.h.tenant, c.h.main, made.visitId, c.doctorId, item, c.adminId],
    );
    if (parts.skipOrder) return made;
    await client.query(
      `INSERT INTO ipd_orders (id, tenant_id, branch_id, admission_id, visit_id, order_id,
         charge_item_id, doctor_profile_id, price_paise, ordered_by, created_at, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now(), $1)`,
      [
        made.orderId,
        c.h.tenant,
        c.h.main,
        a.id,
        made.visitId,
        made.testId,
        item,
        c.doctorId,
        price,
        c.adminId,
      ],
    );
    if (parts.study) await study(client, a, made, item);
    const charged = parts.charge === undefined ? price || null : parts.charge;
    if (charged !== null) await charge(client, a, made.orderId, charged);
    return made;
  }

  const study = (client: Client, a: Admission, made: Made, item = scan) =>
    client.query(
      `INSERT INTO radiology_studies (id, tenant_id, branch_id, visit_id, patient_id, order_id,
         charge_item_id, code_snapshot, name_snapshot, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'XR1', 'X-ray chest PA view', now())`,
      [made.studyId, c.h.tenant, c.h.main, made.visitId, a.patientId, made.testId, item],
    );
  const charge = (
    client: Client,
    a: Admission,
    orderId: string,
    paise: number,
    reverses: string | null = null,
  ) =>
    client.query(
      `INSERT INTO ipd_charges (id, tenant_id, branch_id, admission_id, entry_type, kind, source,
         charge_date, quantity, unit_price_paise, amount_paise, description_snapshot, ipd_order_id,
         reverses_id, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5::text::ipd_charge_entry, 'INVESTIGATION', 'ORDER', current_date,
         1, $6, $6, 'Ordered', $7, $8, $9, now())`,
      [
        rowId('charge'),
        c.h.tenant,
        c.h.main,
        a.id,
        reverses ? 'REVERSAL' : 'CHARGE',
        paise,
        orderId,
        reverses,
        c.adminId,
      ],
    );
  const chargeId = async (client: Client, orderId: string) =>
    (
      await client.query(
        `SELECT id FROM ipd_charges WHERE ipd_order_id = $1 AND entry_type = 'CHARGE'`,
        [orderId],
      )
    ).rows[0].id as string;
  const close = (client: Client, orderId: string, status = 'CANCELLED') =>
    client.query(
      `UPDATE ipd_orders SET status = $2, cancelled_by = $3, cancelled_at = now(),
         cancel_reason = 'why' WHERE id = $1`,
      [orderId, status, c.adminId],
    );
  const notDone = (client: Client, studyId: string) =>
    client.query(`UPDATE radiology_studies SET status = 'NOT_DONE' WHERE id = $1`, [studyId]);
  const statusOf = async (id: string) =>
    (await owner.ipdOrder.findUniqueOrThrow({ where: { id } })).status;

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
    expect(await columnsWith('hospigo_app', 'UPDATE')).toEqual(CHANGEABLE);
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
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM pg_class cl, aclexplode(cl.relacl) a
        WHERE cl.oid = $1::regclass AND a.grantee = 0`,
      [TABLE],
    );
    expect(rows[0].n).toBe(0);
  });

  it('forces row level security, so another hospital sees and changes nothing', async () => {
    const { rows } = await db.query(
      `SELECT relrowsecurity AS on, relforcerowsecurity AS forced FROM pg_class WHERE oid = $1::regclass`,
      [TABLE],
    );
    expect(rows[0]).toEqual({ on: true, forced: true });
    const policies = await db.query(
      `SELECT roles::text AS roles, qual, with_check FROM pg_policies WHERE tablename = $1`,
      [TABLE],
    );
    expect(policies.rows).toHaveLength(1);
    expect(policies.rows[0].roles).toBe('{hospigo_app}');
    expect(policies.rows[0].qual).toContain('app.tenant_id');
    expect(policies.rows[0].with_check).toContain('app.tenant_id');

    const a = await admission();
    const made = await tx(appDb, () => write(appDb, a));
    await appDb.query('BEGIN');
    await appDb.query(`SELECT set_config('app.tenant_id', $1, true)`, [other.h.tenant]);
    const seen = await appDb.query(`SELECT id FROM ipd_orders WHERE id = $1`, [made.orderId]);
    const changed = await close(appDb, made.orderId);
    await appDb.query('ROLLBACK');
    expect(seen.rows).toHaveLength(0);
    expect(changed.rowCount).toBe(0);
  });

  describe.each(logins)('written by %s', (_name, client) => {
    it('takes an order with its charge, and refuses one without or with another amount', async () => {
      const a = await admission();
      await tx(client(), () => write(client(), a));
      await tx(client(), () => write(client(), a, { price: 0 }));
      await expect(tx(client(), () => write(client(), a, { charge: null }))).rejects.toThrow(
        /written together/,
      );
      await expect(tx(client(), () => write(client(), a, { charge: 1 }))).rejects.toThrow(
        /its own price/,
      );
      await expect(
        tx(client(), async () => {
          const made = await write(client(), a);
          await charge(client(), a, made.orderId, PRICE);
        }),
      ).rejects.toThrow(/ipd_charges_order_key/);
      await expect(tx(client(), () => write(client(), a, { skipOrder: true }))).rejects.toThrow(
        /needs its inpatient order/,
      );
    });

    it('takes the order only of the admitted patient, on an open admission', async () => {
      const a = await admission();
      const b = await admission();
      await expect(
        tx(client(), () => write(client(), a, { patientId: b.patientId })),
      ).rejects.toThrow(/admitted patient/);
      await owner.ipdAdmission.update({ where: { id: b.id }, data: { status: 'DISCHARGED' } });
      await expect(tx(client(), () => write(client(), b))).rejects.toThrow(/open admission/);
    });

    it('never puts a bill on an inpatient order visit', async () => {
      const a = await admission();
      const made = await tx(client(), () => write(client(), a));
      await expect(
        tx(client(), () =>
          client().query(
            `INSERT INTO bills (id, tenant_id, branch_id, visit_id, bill_type, bill_number,
               subtotal_paise, tax_paise, total_paise, idempotency_key, created_by)
             VALUES ($1, $2, $3, $4, 'INVESTIGATION', $1, 100, 0, 100, $1, $5)`,
            [rowId('bill'), c.h.tenant, c.h.main, made.visitId, c.adminId],
          ),
        ),
      ).rejects.toThrow(/never billed at the counter/);
    });

    it('keeps the study without a bill for an order, and NOT_DONE only from waiting or started', async () => {
      const a = await admission();
      const made = await tx(client(), () => write(client(), a, { item: scan, study: true }));
      // a study without a bill needs an inpatient order
      const stray = { ...made, studyId: rowId('study'), testId: 'no-such-order' };
      await expect(tx(client(), () => study(client(), a, stray))).rejects.toThrow(
        /needs an inpatient order/,
      );
      // alone, not done is refused: it goes with its order and the charge
      await expect(tx(client(), () => notDone(client(), made.studyId))).rejects.toThrow(
        /written with its inpatient order/,
      );
      await expect(
        tx(client(), async () => {
          await close(client(), made.orderId, 'NOT_DONE');
        }),
      ).rejects.toThrow(/written together|leaves the work list/);
      await tx(client(), async () => {
        await notDone(client(), made.studyId);
        await close(client(), made.orderId, 'NOT_DONE');
        await charge(client(), a, made.orderId, PRICE, await chargeId(client(), made.orderId));
      });
      expect(await statusOf(made.orderId)).toBe('NOT_DONE');
      // final
      await expect(
        tx(client(), () =>
          client().query(`UPDATE radiology_studies SET status = 'BILLED' WHERE id = $1`, [
            made.studyId,
          ]),
        ),
      ).rejects.toThrow(/does not change/);

      const done = await tx(client(), () => write(client(), a, { item: scan, study: true }));
      await owner.radiologyStudy.update({
        where: { id: done.studyId },
        data: { status: 'DONE', technicianId: c.adminId, doneAt: new Date() },
      });
      await expect(tx(client(), () => notDone(client(), done.studyId))).rejects.toThrow(
        /only a waiting or started/,
      );
    });

    it('cancels only with the reversal, and takes no reversal without the cancel', async () => {
      const a = await admission();
      const made = await tx(client(), () => write(client(), a));
      await expect(tx(client(), () => close(client(), made.orderId))).rejects.toThrow(
        /written together/,
      );
      await expect(
        tx(client(), async () =>
          charge(client(), a, made.orderId, PRICE, await chargeId(client(), made.orderId)),
        ),
      ).rejects.toThrow(/taken back only with its order/);
      await tx(client(), async () => {
        await close(client(), made.orderId);
        await charge(client(), a, made.orderId, PRICE, await chargeId(client(), made.orderId));
      });
      await expect(tx(client(), () => close(client(), made.orderId, 'NOT_DONE'))).rejects.toThrow(
        /does not move that way/,
      );
      await expect(
        tx(client(), () => client().query(`DELETE FROM ipd_orders WHERE id = $1`, [made.orderId])),
      ).rejects.toThrow(/permission denied|append-only/);
      expect(await statusOf(made.orderId)).toBe('CANCELLED');
    });

    it('is written only in a read committed transaction', async () => {
      const a = await admission();
      for (const isolation of ['REPEATABLE READ', 'SERIALIZABLE']) {
        await expect(tx(client(), () => write(client(), a), { isolation })).rejects.toThrow(
          /read committed/,
        );
      }
    });
  });

  it('refuses a commit that can no longer read the order', async () => {
    const a = await admission();
    await expect(
      tx(appDb, () => write(appDb, a), { tenantAtCommit: other.h.tenant }),
    ).rejects.toThrow(/not found|needs its inpatient order/);
    expect(await owner.ipdOrder.count({ where: { admissionId: a.id } })).toBe(0);
  });

  it('never changes what was ordered: the application may not, and the owner is refused', async () => {
    const a = await admission();
    const made = await tx(appDb, () => write(appDb, a));
    for (const set of [`price_paise = 1`, `admission_id = 'x'`, `note = 'other'`]) {
      const sql = `UPDATE ipd_orders SET ${set} WHERE id = $1`;
      await expect(tx(appDb, () => appDb.query(sql, [made.orderId]))).rejects.toThrow(
        /permission denied/,
      );
      await expect(tx(db, () => db.query(sql, [made.orderId]))).rejects.toThrow(/never changes/);
    }
  });

  it('keeps a test with a waiting inpatient order a lab test, also against a direct write', async () => {
    const a = await admission();
    await tx(appDb, () => write(appDb, a));
    await expect(
      owner.chargeItem.update({ where: { id: lab }, data: { kind: 'PROCEDURE' } }),
    ).rejects.toThrow(/waiting inpatient order/);
  });

  it('adds no outpatient order to an inpatient order visit', async () => {
    const a = await admission();
    const made = await tx(appDb, () => write(appDb, a));
    await expect(
      tx(appDb, () =>
        appDb.query(
          `INSERT INTO investigation_orders (id, tenant_id, branch_id, visit_id, doctor_profile_id,
             charge_item_id, code_snapshot, name_snapshot, ordered_by)
           SELECT $1, $2, $3, $4, $5, id, code, name, $7 FROM charge_items WHERE id = $6`,
          [rowId('opd'), c.h.tenant, c.h.main, made.visitId, c.doctorId, scan, c.adminId],
        ),
      ),
    ).rejects.toThrow(/no outpatient order/);
  });

  it('takes new tally lines for procedures only', async () => {
    const a = await admission();
    await expect(
      owner.ipdTallyEntry.create({
        data: {
          tenantId: c.h.tenant,
          branchId: c.h.main,
          admissionId: a.id,
          tallyDate: new Date(),
          kind: 'PROCEDURE',
          doctorProfileId: c.doctorId,
          quantity: 1,
          chargeItemId: lab,
          idempotencyKey: rowId('tally'),
          createdBy: c.adminId,
        },
      }),
    ).rejects.toThrow(/priced items/);
  });
});
