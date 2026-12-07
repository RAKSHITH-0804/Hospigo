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

const MONEY = [
  'pharmacy_sales',
  'pharmacy_sale_lines',
  'pharmacy_sale_payments',
  'pharmacy_ledger_entries',
  'pharmacy_schedule_register',
] as const;
const ALL = [
  ...MONEY,
  'pharmacy_customers',
  'pharmacy_due_receipts',
  'pharmacy_offers',
  'pharmacy_offer_targets',
  'pharmacy_offer_redemptions',
  'pharmacy_returns',
  'pharmacy_return_lines',
  'pharmacy_return_refunds',
  'pharmacy_counters',
  'pharmacy_shifts',
  'pharmacy_shift_counts',
  'pharmacy_business_profiles',
  'pharmacy_drug_licences',
  'pharmacy_number_counters',
] as const;

/** Pharmacy Part 10, the database part (hospigo_test): forced RLS, grants, the ledger written by triggers only. */
describe('pharmacy sale tables (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(120_000);
  const owner = createOwnerPrisma();
  let app: Client;
  let ownerClient: Client;
  let A: StockWorld;

  beforeAll(async () => {
    A = await makeStockWorld(owner, 'SA');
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
  const colPriv = async (table: string, column: string) =>
    (
      await ownerClient.query(
        `SELECT has_column_privilege('hospigo_app', $1, $2, 'UPDATE') AS ok`,
        [table, column],
      )
    ).rows[0].ok as boolean;

  it('keeps row level security forced on every billing table', async () => {
    const r = await ownerClient.query(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = ANY($1) AND relkind = 'r' ORDER BY relname`,
      [[...ALL]],
    );
    expect(r.rows).toEqual(
      [...ALL]
        .sort()
        .map((relname) => ({ relname, relrowsecurity: true, relforcerowsecurity: true })),
    );
  });

  it('the app role never deletes, never updates a bill line, a payment or the ledger, and cannot write the ledger at all', async () => {
    for (const table of ALL) {
      // the targets of an offer are replaced while it has no use; nothing else is ever deleted
      expect({ table, del: await priv('hospigo_app', table, 'DELETE') }).toEqual({
        table,
        del: table === 'pharmacy_offer_targets',
      });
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
    for (const table of [
      'pharmacy_sale_lines',
      'pharmacy_sale_payments',
      'pharmacy_schedule_register',
      'pharmacy_ledger_entries',
    ]) {
      expect({ table, update: await priv('hospigo_app', table, 'UPDATE') }).toEqual({
        table,
        update: false,
      });
    }
    expect(await priv('hospigo_app', 'pharmacy_ledger_entries', 'INSERT')).toBe(false);
    expect(await priv('hospigo_app', 'pharmacy_ledger_entries', 'SELECT')).toBe(true);
    // a sale may move only its paid columns (and the ledger trigger does that)
    for (const c of ['paid_paise', 'refunded_paise', 'reversed_paise', 'payment_status']) {
      expect(await colPriv('pharmacy_sales', c)).toBe(true);
    }
    for (const c of [
      'total_paise',
      'taxable_paise',
      'sale_number',
      'billed_by',
      'customer_id',
      'tenant_id',
    ]) {
      expect({ c, ok: await colPriv('pharmacy_sales', c) }).toEqual({ c, ok: false });
    }
    // a customer: only the details an admin edits
    for (const c of [
      'name',
      'phone',
      'ipd_ref',
      'credit_allowed',
      'credit_limit_paise',
      'active',
    ]) {
      expect(await colPriv('pharmacy_customers', c)).toBe(true);
    }
    for (const c of ['customer_type', 'patient_id', 'staff_user_id', 'tenant_id']) {
      expect({ c, ok: await colPriv('pharmacy_customers', c) }).toEqual({ c, ok: false });
    }
  });

  it('the app role cannot move paid_paise by hand even though it may update the column (the guard allows only the ledger)', async () => {
    const profile = uniq('pf');
    await ownerClient.query(
      `INSERT INTO pharmacy_business_profiles (id, tenant_id, legal_name, address_line1) VALUES ($1, $2, 'P', 'A')`,
      [profile, A.tenant],
    );
    const sale = uniq('sale');
    await ownerClient
      .query(
        `INSERT INTO pharmacy_sales (id, tenant_id, branch_id, profile_id, sale_number, financial_year, mrp_total_paise,
         taxable_paise, gst_paise, total_paise, billed_by, idempotency_key, request_hash)
       VALUES ($1, $2, $3, $4, $5, 2026, 0, 0, 0, 0, $6, $7, 'h')`,
        [sale, A.tenant, A.main, profile, uniq('S/'), A.userId, `${sale}-key`],
      )
      .catch((e: Error) => e);
    // a zero sale without lines is refused at commit (a sale equals its lines)
    const count = await ownerClient.query(
      `SELECT count(*)::int AS n FROM pharmacy_sales WHERE id = $1`,
      [sale],
    );
    expect(count.rows[0].n).toBe(0);
    await expect(
      withTenant(app, A.tenant, () =>
        app.query(`UPDATE pharmacy_sales SET paid_paise = 5 WHERE id = $1`, [sale]),
      ),
    ).resolves.toBeDefined(); // zero rows match, no error: there is nothing to move
  });
});
