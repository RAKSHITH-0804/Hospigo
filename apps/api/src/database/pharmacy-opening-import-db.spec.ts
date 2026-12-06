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

const TABLES = ['pharmacy_opening_imports', 'pharmacy_opening_import_rows'] as const;

/** Pharmacy P1c(b), the database part (hospigo_test): row level security, grants, status moves, once per year. */
describe('pharmacy opening import tables (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(120_000);
  const owner = createOwnerPrisma();
  let app: Client;
  let ownerClient: Client;
  let A: StockWorld;
  let B: StockWorld;

  const sha = 'a'.repeat(64);
  async function addImport(
    w: StockWorld,
    o: {
      branch?: string;
      status?: string;
      period?: number | null;
      errors?: number;
      total?: number;
    } = {},
  ): Promise<string> {
    const id = uniq('oi');
    const status = o.status ?? 'PREVIEW';
    const posted = status !== 'PREVIEW';
    await ownerClient.query(
      `INSERT INTO pharmacy_opening_imports (id, tenant_id, branch_id, status, period, file_name, file_sha256,
         total_rows, error_rows, created_by, posted_by, posted_at, undone_by, undone_at)
       VALUES ($1, $2, $3, $4, $5, 'f.xlsx', $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        id,
        w.tenant,
        o.branch ?? w.main,
        status,
        o.period === undefined ? (posted ? 2026 : null) : o.period,
        sha,
        o.total ?? 2,
        o.errors ?? 0,
        w.userId,
        posted ? w.userId : null,
        posted ? new Date() : null,
        status === 'UNDONE' ? w.userId : null,
        status === 'UNDONE' ? new Date() : null,
      ],
    );
    return id;
  }
  /** One row; `cols` and `vals` are the extra columns and their literal values. */
  const addRow = (w: StockWorld, importId: string, rowNumber: number, cols = '', vals = '') =>
    ownerClient.query(
      `INSERT INTO pharmacy_opening_import_rows (id, tenant_id, import_id, row_number, raw${cols ? `, ${cols}` : ''})
       VALUES ($1, $2, $3, $4, '{}'::jsonb${vals ? `, ${vals}` : ''})`,
      [uniq('or'), w.tenant, importId, rowNumber],
    );
  const ERR = ['error_code, error_field', "'EXPIRED', 'expiry'"] as const;

  beforeAll(async () => {
    A = await makeStockWorld(owner, 'OA');
    B = await makeStockWorld(owner, 'OB');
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

  describe('row level security and grants', () => {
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

    it('hospital A sees nothing of hospital B, an unset hospital sees nothing, and A cannot write as B', async () => {
      const id = await addImport(B);
      await addRow(B, id, 2, ...ERR);
      for (const table of TABLES) {
        const asA = await withTenant(
          app,
          A.tenant,
          async () =>
            (await app.query(`SELECT 1 FROM ${table} WHERE tenant_id = $1`, [B.tenant])).rowCount,
        );
        const unset = await withTenant(
          app,
          null,
          async () => (await app.query(`SELECT 1 FROM ${table}`)).rowCount,
        );
        expect({ table, asA, unset }).toEqual({ table, asA: 0, unset: 0 });
      }
      await expect(
        withTenant(app, A.tenant, () =>
          app.query(
            `INSERT INTO pharmacy_opening_imports (id, tenant_id, branch_id, file_name, file_sha256, total_rows, error_rows, created_by)
             VALUES ($1, $2, $3, 'x.xlsx', $4, 1, 0, $5)`,
            [uniq('oi'), B.tenant, B.main, sha, B.userId],
          ),
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it('the application login reads, adds and moves the status only (never deletes); the owner holds all; HQ, patient and security hold nothing', async () => {
      const priv = async (role: string, table: string, kind: string) =>
        (
          await ownerClient.query(`SELECT has_table_privilege($1, $2, $3) AS ok`, [
            role,
            table,
            kind,
          ])
        ).rows[0].ok as boolean;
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
      // column level: only the status columns of the imports can be updated by the application login
      const col = async (column: string) =>
        (
          await ownerClient.query(
            `SELECT has_column_privilege('hospigo_app', 'pharmacy_opening_imports', $1, 'UPDATE') AS ok`,
            [column],
          )
        ).rows[0].ok as boolean;
      expect(await col('status')).toBe(true);
      expect(await col('posted_at')).toBe(true);
      expect(await col('file_sha256')).toBe(false);
      expect(await col('error_rows')).toBe(false);
      await expect(
        withTenant(app, A.tenant, () => app.query(`DELETE FROM pharmacy_opening_imports`)),
      ).rejects.toThrow(/permission denied/);
      await expect(
        withTenant(app, A.tenant, () =>
          app.query(`UPDATE pharmacy_opening_import_rows SET error_field = 'x'`),
        ),
      ).rejects.toThrow(/permission denied/);
    });
  });

  describe('rules of an import', () => {
    it('checks the counts, the status words, the posted columns and that only a clean file is posted', async () => {
      await expect(addImport(A, { total: 0 })).rejects.toThrow(/counts_chk/);
      await expect(addImport(A, { total: 1, errors: 2 })).rejects.toThrow(/counts_chk/);
      await expect(addImport(A, { status: 'DONE' })).rejects.toThrow(/status_chk/);
      await expect(addImport(A, { status: 'POSTED', period: null })).rejects.toThrow(/posted_chk/);
      await expect(addImport(A, { status: 'POSTED', period: 2025, errors: 1 })).rejects.toThrow(
        /clean_chk/,
      );
    });

    it('one POSTED import per branch and year; another branch, another year and an UNDONE one are fine', async () => {
      const first = await addImport(A, { status: 'POSTED', period: 2031 });
      await expect(addImport(A, { status: 'POSTED', period: 2031 })).rejects.toThrow(
        /posted_key|duplicate/,
      );
      await addImport(A, { status: 'POSTED', period: 2032 });
      await addImport(A, { status: 'POSTED', period: 2031, branch: A.second });
      await addImport(B, { status: 'POSTED', period: 2031 });
      await addImport(A, { status: 'UNDONE', period: 2031 });
      await addImport(A, { status: 'PREVIEW' });
      // after the first is undone, the branch may post the year again
      await withTenant(app, A.tenant, () =>
        app.query(
          `UPDATE pharmacy_opening_imports SET status = 'UNDONE', undone_by = $2, undone_at = now() WHERE id = $1`,
          [first, A.userId],
        ),
      );
      await addImport(A, { status: 'POSTED', period: 2031 });
    });

    it('the status moves only PREVIEW to POSTED to UNDONE, and nothing else can change', async () => {
      const move = (id: string, set: string, params: unknown[] = []) =>
        withTenant(app, A.tenant, () =>
          app.query(`UPDATE pharmacy_opening_imports SET ${set} WHERE id = $1`, [id, ...params]),
        );
      const id = await addImport(A);
      await expect(
        move(id, `status = 'UNDONE', undone_by = $2, undone_at = now()`, [A.userId]),
      ).rejects.toThrow(/cannot move from PREVIEW to UNDONE/);
      await move(id, `status = 'POSTED', period = 2040, posted_by = $2, posted_at = now()`, [
        A.userId,
      ]);
      await expect(move(id, `status = 'PREVIEW', period = NULL`)).rejects.toThrow(
        /cannot move|chk/,
      );
      await expect(move(id, `status = 'POSTED'`)).rejects.toThrow(/cannot move/);
      await move(id, `status = 'UNDONE', undone_by = $2, undone_at = now()`, [A.userId]);
      await expect(move(id, `status = 'POSTED'`)).rejects.toThrow(/cannot move from UNDONE/);
      // the owner is held to the same rule for the counts and the file
      await expect(
        ownerClient.query(`UPDATE pharmacy_opening_imports SET total_paise = 5 WHERE id = $1`, [
          id,
        ]),
      ).rejects.toThrow(/status/);
    });
  });

  describe('rows of an import', () => {
    it('a row without an error must be complete; the row number starts at 2 and is unique per import', async () => {
      const id = await addImport(A);
      await addRow(A, id, 2, ...ERR);
      await expect(addRow(A, id, 3, 'medicine_code', "'X'")).rejects.toThrow(/ok_chk/);
      await expect(addRow(A, id, 1, ...ERR)).rejects.toThrow(/row_chk/);
      await expect(addRow(A, id, 2, ...ERR)).rejects.toThrow(/row_key|duplicate/);
      await expect(addRow(A, id, 4, 'error_code', "'EXPIRED'")).rejects.toThrow(/error_chk/);
      await expect(
        addRow(A, id, 5, 'entered_unit, error_code, error_field', "'CRATE', 'X', 'unit'"),
      ).rejects.toThrow(/unit_chk/);
      await addRow(
        A,
        id,
        6,
        'medicine_id, batch_number, expiry_date, entered_unit, entered_quantity, entered_price_paise, mrp_per_pack_paise',
        `'${A.medicines.boxed}', 'LOT1', '2030-01-31', 'PACK', 3, 100, 200`,
      );
    });

    it('deleting the import (owner only) removes its rows', async () => {
      const id = await addImport(A);
      await addRow(A, id, 2, ...ERR);
      await ownerClient.query(`DELETE FROM pharmacy_opening_imports WHERE id = $1`, [id]);
      const left = await ownerClient.query(
        `SELECT 1 FROM pharmacy_opening_import_rows WHERE import_id = $1`,
        [id],
      );
      expect(left.rowCount).toBe(0);
    });
  });

  describe('hardening: who, which medicine, and what an import may change', () => {
    it('the people and the medicine of an import are real and of the same hospital', async () => {
      const id = await addImport(A);
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_opening_imports SET status = 'POSTED', period = 2026, posted_by = 'nosuchuser', posted_at = now() WHERE id = $1`,
          [id],
        ),
      ).rejects.toThrow(/posted_by_fkey/);
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_opening_imports SET status = 'POSTED', period = 2026, posted_by = $2, posted_at = now() WHERE id = $1`,
          [id, B.userId],
        ),
      ).rejects.toThrow(/posted_by_fkey/);
      const bad = uniq('oi');
      await expect(
        ownerClient.query(
          `INSERT INTO pharmacy_opening_imports (id, tenant_id, branch_id, file_name, file_sha256, total_rows, error_rows, created_by)
           VALUES ($1, $2, $3, 'f.xlsx', $4, 1, 0, $5)`,
          [bad, A.tenant, A.main, sha, B.userId],
        ),
      ).rejects.toThrow(/created_by_fkey/);
      const posted = await addImport(A, { status: 'POSTED', period: 2231 });
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_opening_imports SET status = 'UNDONE', undone_by = $2, undone_at = now() WHERE id = $1`,
          [posted, B.userId],
        ),
      ).rejects.toThrow(/undone_by_fkey/);
      const rowImport = await addImport(A);
      await expect(
        addRow(
          A,
          rowImport,
          2,
          'medicine_id, error_code, error_field',
          `'nosuchmedicine', 'EXPIRED', 'expiry'`,
        ),
      ).rejects.toThrow(/medicine_fkey/);
      await expect(
        addRow(
          A,
          rowImport,
          3,
          'medicine_id, error_code, error_field',
          `'${B.medicines.boxed}', 'EXPIRED', 'expiry'`,
        ),
      ).rejects.toThrow(/medicine_fkey/);
      await addRow(
        A,
        rowImport,
        4,
        'medicine_id, error_code, error_field',
        `'${A.medicines.boxed}', 'EXPIRED', 'expiry'`,
      );
    });

    it('the file name never changes; period and the posting person and time are set only when posting; the undo person and time only when undoing', async () => {
      const set = (id: string, sql: string, params: unknown[] = []) =>
        ownerClient.query(`UPDATE pharmacy_opening_imports SET ${sql} WHERE id = $1`, [
          id,
          ...params,
        ]);
      const post = `status = 'POSTED', period = 2040, posted_by = $2, posted_at = now()`;
      const a = await addImport(A);
      await expect(set(a, `${post}, file_name = 'other.xlsx'`, [A.userId])).rejects.toThrow(
        /only the status columns/,
      );
      await expect(
        set(a, `${post}, undone_by = $2, undone_at = now()`, [A.userId]),
      ).rejects.toThrow(/only when the import is undone/);
      await set(a, post, [A.userId]); // the real posting works
      // undoing: the year, the poster and the time stay exactly as they were
      await expect(
        set(a, `status = 'UNDONE', period = 2041, undone_by = $2, undone_at = now()`, [A.userId]),
      ).rejects.toThrow(/set only when the import is posted/);
      await expect(
        set(a, `status = 'UNDONE', posted_by = NULL, undone_by = $2, undone_at = now()`, [
          A.userId,
        ]),
      ).rejects.toThrow(/set only when the import is posted/);
      await expect(
        set(
          a,
          `status = 'UNDONE', posted_at = now() + interval '1 day', undone_by = $2, undone_at = now()`,
          [A.userId],
        ),
      ).rejects.toThrow(/set only when the import is posted/);
      // the application login is held to the same rules (it may write these columns, but only at the right move)
      await expect(
        withTenant(app, A.tenant, () =>
          app.query(
            `UPDATE pharmacy_opening_imports SET status = 'UNDONE', period = 2041, undone_by = $2, undone_at = now() WHERE id = $1`,
            [a, A.userId],
          ),
        ),
      ).rejects.toThrow(/set only when the import is posted/);
      await withTenant(app, A.tenant, () =>
        app.query(
          `UPDATE pharmacy_opening_imports SET status = 'UNDONE', undone_by = $2, undone_at = now() WHERE id = $1`,
          [a, A.userId],
        ),
      );
      await expect(set(a, `status = 'POSTED'`)).rejects.toThrow(/status cannot move/);
    });

    it('the rows of a posted import, and the import itself, are never changed or deleted (owner included); a preview still can be deleted', async () => {
      const id = await addImport(A);
      await addRow(A, id, 2, ...ERR);
      await ownerClient.query(
        `UPDATE pharmacy_opening_import_rows SET error_code = 'EXPIRED' WHERE import_id = $1`,
        [id],
      ); // a preview row may still be fixed
      await ownerClient.query(
        `UPDATE pharmacy_opening_imports SET status = 'POSTED', period = 2050, posted_by = $2, posted_at = now() WHERE id = $1`,
        [id, A.userId],
      );
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_opening_import_rows SET error_code = 'X' WHERE import_id = $1`,
          [id],
        ),
      ).rejects.toThrow(/rows of a posted import/);
      await expect(
        ownerClient.query(`DELETE FROM pharmacy_opening_import_rows WHERE import_id = $1`, [id]),
      ).rejects.toThrow(/rows of a posted import/);
      await expect(
        ownerClient.query(`DELETE FROM pharmacy_opening_imports WHERE id = $1`, [id]),
      ).rejects.toThrow(/never deleted/);
      await ownerClient.query(
        `UPDATE pharmacy_opening_imports SET status = 'UNDONE', undone_by = $2, undone_at = now() WHERE id = $1`,
        [id, A.userId],
      );
      await expect(
        ownerClient.query(`DELETE FROM pharmacy_opening_import_rows WHERE import_id = $1`, [id]),
      ).rejects.toThrow(/rows of a posted import/);
      await expect(ownerClient.query(`TRUNCATE pharmacy_opening_import_rows`)).rejects.toThrow(
        /cannot be truncated/,
      );
      const left = await ownerClient.query(
        `SELECT 1 FROM pharmacy_opening_import_rows WHERE import_id = $1`,
        [id],
      );
      expect(left.rowCount).toBe(1);
    });
  });
});
