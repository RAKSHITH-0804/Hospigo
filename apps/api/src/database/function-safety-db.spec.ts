import 'dotenv/config';
import { readFileSync } from 'fs';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { Client } from 'pg';
import { createPgClient, requireTestDatabaseUrl } from './db-test.util';
import { testDbName } from './test-db-name';

loadEnv({ path: path.resolve(__dirname, '../../../../.env') });

/**
 * Money guards step 1. PostgreSQL looks in the session's temporary schema FIRST for a table or type name unless
 * the search path names pg_temp itself. A function that writes `ledger_entries` could then write a temporary table
 * made by the caller, and run the caller's trigger with the function owner's rights. So every function of ours
 * ends its search path with pg_temp, and no application login may make temporary tables at all.
 */
describe('database functions cannot be fooled by temporary tables (hospigo_test)', () => {
  requireTestDatabaseUrl();
  const PINNED = 'search_path=pg_catalog, public, pg_temp';
  let owner: Client;

  beforeAll(async () => {
    owner = createPgClient('owner');
    await owner.connect();
  });
  afterAll(async () => {
    await owner.end();
  });

  /** Every function of the public schema that no extension owns: ours. */
  const ourFunctions = async () =>
    (
      await owner.query<{ fn: string; proconfig: string[] | null }>(
        `SELECT p.oid::regprocedure::text AS fn, p.proconfig
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND NOT EXISTS (SELECT 1 FROM pg_depend d
                             WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
          ORDER BY 1`,
      )
    ).rows;

  it('finds the functions at all (so this test cannot pass by looking at nothing)', async () => {
    const names = (await ourFunctions()).map((r) => r.fn);
    expect(names.length).toBeGreaterThanOrEqual(130);
    expect(names).toEqual(
      expect.arrayContaining([
        'payments_after_insert()',
        'cuid_like()',
        'ipd_deposit_left(text,text)',
        'ledger_entries_after_insert()',
      ]),
    );
  });

  // No exceptions: none of the small SQL helpers is used by a row level security policy or an index, so losing
  // inlining costs nothing on reads. A new function (or CREATE OR REPLACE without the SET line) fails here.
  it('every function of ours ends its search path with pg_temp', async () => {
    const loose = (await ourFunctions())
      .filter((r) => !(r.proconfig ?? []).includes(PINNED))
      .map((r) => r.fn);
    expect(loose).toEqual([]);
  });

  const LOGINS = [
    ['hospigo_app', () => createPgClient('app')],
    ['hospigo_hq', () => createPgClient('hq')],
    [
      'hospigo_patient',
      () => {
        const url = new URL(process.env.DATABASE_URL_PATIENT as string);
        url.pathname = `/${testDbName()}`;
        return new Client({ connectionString: url.toString(), connectionTimeoutMillis: 5000 });
      },
    ],
  ] as const;

  it.each(LOGINS)('the %s login cannot make a temporary table', async (role, make) => {
    const client = make();
    await client.connect();
    try {
      const who = await client.query<{ who: string; db: string }>(
        'SELECT current_user AS who, current_database() AS db',
      );
      expect(who.rows[0]).toEqual({ who: role, db: testDbName() });
      await expect(client.query('CREATE TEMPORARY TABLE ledger_entries (id text)')).rejects.toThrow(
        /permission denied to create temporary tables/,
      );
    } finally {
      await client.end();
    }
  });

  // The migration is what closes a database that already exists, without rerunning create-roles.mjs. CI and the
  // rebuild of this database revoke by other roads, so give the right back and let the migration take it.
  it('the revoke migration itself takes the TEMPORARY right away', async () => {
    const sql = readFileSync(
      path.resolve(
        __dirname,
        '../../prisma/migrations/20261231130100_revoke_temporary/migration.sql',
      ),
      'utf8',
    );
    const { rows } = await owner.query<{ db: string }>('SELECT current_database() AS db');
    expect(rows[0]?.db).toBe(testDbName());
    const database = owner.escapeIdentifier(testDbName());
    const holders = async () =>
      (
        await owner.query<{ role: string }>(
          `SELECT r.role
             FROM unnest(ARRAY['public', 'hospigo_app', 'hospigo_hq', 'hospigo_patient',
                               'hospigo_security']) AS r(role)
            WHERE has_database_privilege(r.role, current_database(), 'TEMPORARY')`,
        )
      ).rows.map((r) => r.role);
    try {
      await owner.query(`GRANT TEMPORARY ON DATABASE ${database} TO PUBLIC`);
      expect(await holders()).toHaveLength(5);
      await owner.query(sql);
      expect(await holders()).toEqual([]);
    } finally {
      await owner.query(`REVOKE TEMPORARY ON DATABASE ${database} FROM PUBLIC`);
    }
  });

  // The two scripts that build a database say the same, so a new one is closed before any migration runs.
  it.each(['create-roles.mjs', 'recreate-dev-db.mjs'])('%s revokes TEMPORARY too', (file) => {
    const script = readFileSync(path.resolve(__dirname, '../../../../scripts/db', file), 'utf8');
    expect(script).toMatch(/REVOKE TEMPORARY ON DATABASE [^`]+ FROM PUBLIC/);
  });

  // The migration revokes; a REVOKE by someone who may not revoke only warns, so ask the database itself.
  it('nobody but the database owner holds the TEMPORARY right', async () => {
    const roles = ['public', 'hospigo_app', 'hospigo_hq', 'hospigo_patient', 'hospigo_security'];
    for (const role of roles) {
      const { rows } = await owner.query<{ may: boolean }>(
        `SELECT has_database_privilege($1, current_database(), 'TEMPORARY') AS may`,
        [role],
      );
      expect({ role, may: rows[0]?.may }).toEqual({ role, may: false });
    }
    const { rows } = await owner.query<{ may: boolean }>(
      `SELECT has_database_privilege('hospigo_owner', current_database(), 'TEMPORARY') AS may`,
    );
    expect(rows[0]?.may).toBe(true);
  });
});
