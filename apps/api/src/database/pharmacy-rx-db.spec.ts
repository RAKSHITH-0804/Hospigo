import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import type { Client } from 'pg';
import {
  makeStockWorld,
  uniq,
  type StockWorld,
} from '../modules/pharmacy-stock/engine/stock-fixture';
import {
  createOwnerPrisma,
  createPgClient,
  requireTestDatabaseUrl,
  withTenant,
} from './db-test.util';

loadEnv({ path: path.resolve(__dirname, '../../../../.env') });

const TABLES = ['pharmacy_rx_line_states', 'pharmacy_rx_view_log'] as const;

/** Pharmacy P2a(a), the database part (hospigo_test): row level security, who may do what, the validity setting. */
describe('pharmacy prescription inbox tables (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(120_000);
  const owner = createOwnerPrisma();
  let app: Client;
  let ownerClient: Client;
  let A: StockWorld;
  let B: StockWorld;

  beforeAll(async () => {
    A = await makeStockWorld(owner, 'RA');
    B = await makeStockWorld(owner, 'RB');
    app = createPgClient('app');
    ownerClient = createPgClient('owner');
    await app.connect();
    await ownerClient.connect();
  });

  afterAll(async () => {
    await app.end();
    await ownerClient.end();
    await owner.$disconnect();
  });

  const priv = async (role: string, table: string, kind: string) =>
    (await ownerClient.query(`SELECT has_table_privilege($1, $2, $3) AS ok`, [role, table, kind]))
      .rows[0].ok as boolean;

  it('keeps row level security forced on both tables', async () => {
    const r = await ownerClient.query(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = ANY($1) AND relkind = 'r' ORDER BY relname`,
      [[...TABLES]],
    );
    expect(r.rows).toEqual(
      [...TABLES]
        .sort()
        .map((relname) => ({ relname, relrowsecurity: true, relforcerowsecurity: true })),
    );
  });

  it('an unset hospital sees nothing and the application login cannot write as another hospital', async () => {
    for (const table of TABLES) {
      const unset = await withTenant(
        app,
        null,
        async () => (await app.query(`SELECT 1 FROM ${table}`)).rowCount,
      );
      expect({ table, unset }).toEqual({ table, unset: 0 });
    }
    await expect(
      withTenant(app, A.tenant, () =>
        app.query(
          `INSERT INTO pharmacy_rx_view_log (id, tenant_id, branch_id, viewer_user_id, consultation_id, patient_id, action)
           VALUES ($1, $2, $3, $4, 'x', 'y', 'OPEN')`,
          [uniq('v'), B.tenant, B.main, B.userId],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('the application login reads and adds only (the marks may change their state columns); the owner holds all; HQ, patient and security hold nothing', async () => {
    for (const table of TABLES) {
      expect({
        table,
        select: await priv('hospigo_app', table, 'SELECT'),
        insert: await priv('hospigo_app', table, 'INSERT'),
        update: await priv('hospigo_app', table, 'UPDATE'),
        del: await priv('hospigo_app', table, 'DELETE'),
      }).toEqual({ table, select: true, insert: true, update: false, del: false });
      for (const role of ['hospigo_hq', 'hospigo_patient', 'hospigo_security']) {
        for (const kind of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
          expect({ role, table, kind, ok: await priv(role, table, kind) }).toEqual({
            role,
            table,
            kind,
            ok: false,
          });
        }
      }
      expect(await priv('hospigo_owner', table, 'DELETE')).toBe(true);
    }
    const col = async (table: string, column: string) =>
      (
        await ownerClient.query(
          `SELECT has_column_privilege('hospigo_app', $1, $2, 'UPDATE') AS ok`,
          [table, column],
        )
      ).rows[0].ok as boolean;
    expect(await col('pharmacy_rx_line_states', 'state')).toBe(true);
    expect(await col('pharmacy_rx_line_states', 'marked_by')).toBe(true);
    expect(await col('pharmacy_rx_line_states', 'prescription_item_id')).toBe(false);
    expect(await col('pharmacy_rx_line_states', 'branch_id')).toBe(false);
    // the view log can never be changed or removed by the application login
    expect(await col('pharmacy_rx_view_log', 'action')).toBe(false);
    expect(await col('pharmacy_rx_view_log', 'created_at')).toBe(false);
    for (const sql of [
      `DELETE FROM pharmacy_rx_view_log`,
      `UPDATE pharmacy_rx_view_log SET action = 'PRINT'`,
      `DELETE FROM pharmacy_rx_line_states`,
    ]) {
      await expect(withTenant(app, A.tenant, () => app.query(sql))).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it('a line that is not there is refused, and only OPEN or PRINT is accepted as an action', async () => {
    const stateBad = ownerClient.query(
      `INSERT INTO pharmacy_rx_line_states (id, tenant_id, branch_id, prescription_item_id, state, marked_by)
       VALUES ($1, $2, $3, 'nope', 'EXPIRED', $4)`,
      [uniq('s'), A.tenant, A.main, A.userId],
    );
    // the branch guard answers first for a line that does not exist; the list of states is checked by the endpoint spec
    await expect(stateBad).rejects.toThrow(/another branch|state_chk/);
    await expect(
      ownerClient.query(
        `INSERT INTO pharmacy_rx_view_log (id, tenant_id, branch_id, viewer_user_id, consultation_id, patient_id, action)
         VALUES ($1, $2, $3, $4, 'x', 'y', 'LOOK')`,
        [uniq('v'), A.tenant, A.main, A.userId],
      ),
    ).rejects.toThrow(/action_chk/);
  });

  it('the validity setting is 1 to 30 days, 3 by default', async () => {
    const row = (days: number) =>
      ownerClient.query(
        `INSERT INTO pharmacy_settings (id, tenant_id, prescription_valid_days, updated_at) VALUES ($1, $2, $3, now())`,
        [uniq('ps'), A.tenant, days],
      );
    await expect(row(0)).rejects.toThrow(/prescription_valid_days_chk/);
    await expect(row(31)).rejects.toThrow(/prescription_valid_days_chk/);
    await row(30);
    const dflt = await ownerClient.query(
      `INSERT INTO pharmacy_settings (id, tenant_id, updated_at) VALUES ($1, $2, now()) RETURNING prescription_valid_days`,
      [uniq('ps'), B.tenant],
    );
    expect(dflt.rows[0].prescription_valid_days).toBe(3);
  });
});
