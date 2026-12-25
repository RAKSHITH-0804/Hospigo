import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import type { Client } from 'pg';
import { createPgClient, requireTestDatabaseUrl } from './db-test.util';

loadEnv({ path: path.resolve(__dirname, '../../../../.env') });

/** Review fix 4: every Pharmacy trigger function has a pinned search_path (catalog test, hospigo_test). */
describe('pharmacy trigger functions (hospigo_test)', () => {
  requireTestDatabaseUrl();
  let owner: Client;

  beforeAll(async () => {
    owner = createPgClient('owner');
    await owner.connect();
  });
  afterAll(async () => {
    await owner.end();
  });

  const functions = async (where: string) =>
    (
      await owner.query(
        `SELECT p.proname, p.prosecdef, p.proconfig
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname LIKE 'pharmacy_%' AND ${where} ORDER BY 1`,
      )
    ).rows as Array<{ proname: string; prosecdef: boolean; proconfig: string[] | null }>;
  const pinned = (cfg: string[] | null) =>
    (cfg ?? []).some((c) => c === 'search_path=pg_catalog, public, pg_temp');

  it('finds the trigger functions at all (so this test cannot pass by looking at nothing)', async () => {
    const rows = await functions(`p.prorettype = 'trigger'::regtype`);
    expect(rows.length).toBeGreaterThanOrEqual(20);
    expect(rows.map((r) => r.proname)).toEqual(
      expect.arrayContaining([
        'pharmacy_transfers_guard',
        'pharmacy_stock_audits_guard',
        'pharmacy_refuse_truncate',
      ]),
    );
  });

  it('every Pharmacy trigger function pins search_path to pg_catalog, public, pg_temp', async () => {
    const rows = await functions(`p.prorettype = 'trigger'::regtype`);
    expect(rows.filter((r) => !pinned(r.proconfig)).map((r) => r.proname)).toEqual([]);
  });

  it('every SECURITY DEFINER Pharmacy function pins it too', async () => {
    const rows = await functions(`p.prosecdef`);
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.filter((r) => !pinned(r.proconfig)).map((r) => r.proname)).toEqual([]);
  });

  it('every trigger that is on a Pharmacy table calls a function that is pinned', async () => {
    const rows = (
      await owner.query(
        `SELECT c.relname, g.tgname, p.proname, p.proconfig
           FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid JOIN pg_proc p ON p.oid = g.tgfoid
          WHERE NOT g.tgisinternal AND (c.relname LIKE 'pharmacy_%' OR c.relname = 'medicines')`,
      )
    ).rows as Array<{
      relname: string;
      tgname: string;
      proname: string;
      proconfig: string[] | null;
    }>;
    expect(rows.length).toBeGreaterThan(30);
    expect(rows.filter((r) => !pinned(r.proconfig)).map((r) => `${r.relname}.${r.tgname}`)).toEqual(
      [],
    );
  });
});
