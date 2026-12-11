import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import type { Client } from 'pg';
import { StockEngine } from '../modules/pharmacy-stock/engine/stock-engine.service';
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

const TABLES = [
  'pharmacy_supplier_returns',
  'pharmacy_supplier_return_lines',
  'pharmacy_stock_audits',
  'pharmacy_stock_audit_lines',
] as const;

type Batch = { id: string; medicineId: string };

/** Pharmacy P4(b), the database part (hospigo_test): row level security, grants, append-only returns, audit paths. */
describe('pharmacy supplier return and stock audit tables (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(120_000);
  const owner = createOwnerPrisma();
  let app: Client;
  let ownerClient: Client;
  let A: StockWorld;
  let B: StockWorld;

  /** A real batch with stock (made by the engine). */
  async function batchOf(w: StockWorld): Promise<Batch> {
    const medicineId = w.medicines.boxed;
    await owner.$transaction((tx) =>
      new StockEngine().receiveGoods(
        tx,
        { tenantId: w.tenant, branchId: w.main, userId: w.userId, today: '2026-12-05' },
        {
          supplierId: w.supplierId,
          supplierInvoiceNo: uniq('INV'),
          receivedDate: '2026-12-05',
          idempotencyKey: `${uniq('k')}-key-xx`,
          lines: [
            {
              medicineId,
              batchNumber: uniq('LOT').toUpperCase(),
              expiryDate: '2032-12-31',
              enteredUnit: 'PACK',
              enteredQuantity: 1,
              freeQuantity: 0,
              enteredPricePaise: 1000,
              mrpPerPackPaise: 2000,
            },
          ],
        },
      ),
    );
    const b = await owner.pharmacyStockBatch.findFirstOrThrow({
      where: { tenantId: w.tenant, medicineId },
      orderBy: { createdAt: 'desc' },
    });
    return { id: b.id, medicineId };
  }
  async function supplierReturn(
    w: StockWorld,
    key = `${uniq('ret')}-key`,
    supplierId = w.supplierId,
  ): Promise<string> {
    const id = uniq('sr');
    await ownerClient.query(
      `INSERT INTO pharmacy_supplier_returns (id, tenant_id, branch_id, supplier_id, created_by, idempotency_key, request_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, w.tenant, w.main, supplierId, w.userId, key, 'h'.repeat(64)],
    );
    return id;
  }
  async function returnLine(
    w: StockWorld,
    returnId: string,
    b: Batch,
    o: { lineNo?: number; qty?: number; reason?: string } = {},
  ): Promise<string> {
    const id = uniq('sl');
    await ownerClient.query(
      `INSERT INTO pharmacy_supplier_return_lines (id, tenant_id, return_id, line_no, medicine_id, batch_id, quantity_units, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        w.tenant,
        returnId,
        o.lineNo ?? 1,
        b.medicineId,
        b.id,
        o.qty ?? 1,
        o.reason ?? 'Damaged',
      ],
    );
    return id;
  }
  async function audit(w: StockWorld, status = 'OPEN', keepOthers = false): Promise<string> {
    if (status === 'OPEN' && !keepOthers) {
      // a branch has one open audit at a time: close the ones earlier tests left
      await ownerClient.query(
        `UPDATE pharmacy_stock_audits SET status = 'CANCELLED', cancelled_by = $2, cancelled_at = now()
          WHERE tenant_id = $1 AND status = 'OPEN'`,
        [w.tenant, w.userId],
      );
    }
    const id = uniq('au');
    const approved = status === 'APPROVED';
    const cancelled = status === 'CANCELLED';
    await ownerClient.query(
      `INSERT INTO pharmacy_stock_audits (id, tenant_id, branch_id, status, created_by, approved_by, approved_at, cancelled_by, cancelled_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        w.tenant,
        w.main,
        status,
        w.userId,
        approved ? w.userId : null,
        approved ? new Date() : null,
        cancelled ? w.userId : null,
        cancelled ? new Date() : null,
      ],
    );
    return id;
  }
  async function auditLine(w: StockWorld, auditId: string, b: Batch, lineNo = 1): Promise<string> {
    const id = uniq('al');
    await ownerClient.query(
      `INSERT INTO pharmacy_stock_audit_lines (id, tenant_id, audit_id, line_no, medicine_id, batch_id, system_units)
       VALUES ($1, $2, $3, $4, $5, $6, 10)`,
      [id, w.tenant, auditId, lineNo, b.medicineId, b.id],
    );
    return id;
  }
  const setStatus = (id: string, sql: string, params: unknown[] = []) =>
    ownerClient.query(`UPDATE pharmacy_stock_audits SET ${sql} WHERE id = $1`, [id, ...params]);
  const cancelSql = `status = 'CANCELLED', cancelled_by = $2, cancelled_at = now()`;

  beforeAll(async () => {
    A = await makeStockWorld(owner, 'SA');
    B = await makeStockWorld(owner, 'SB');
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

  describe('row level security and grants', () => {
    it('keeps row level security forced on all four tables', async () => {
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
      const b = await batchOf(B);
      const r = await supplierReturn(B);
      await returnLine(B, r, b);
      const a = await audit(B);
      await auditLine(B, a, b);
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
            `INSERT INTO pharmacy_stock_audits (id, tenant_id, branch_id, created_by) VALUES ($1, $2, $3, $4)`,
            [uniq('au'), B.tenant, B.main, B.userId],
          ),
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it('the application login reads and adds, changes only the named audit columns, never deletes; the owner holds all; HQ, patient and security hold nothing', async () => {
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
      for (const c of ['status', 'approved_at', 'cancelled_at', 'lines_changed', 'units_minus']) {
        expect(await colPriv('pharmacy_stock_audits', c)).toBe(true);
      }
      for (const c of ['branch_id', 'created_by', 'note', 'tenant_id', 'created_at']) {
        expect(await colPriv('pharmacy_stock_audits', c)).toBe(false);
      }
      for (const c of ['counted_units', 'counted_by', 'counted_at', 'count_system_quantity']) {
        expect(await colPriv('pharmacy_stock_audit_lines', c)).toBe(true);
      }
      for (const c of ['system_units', 'batch_id', 'audit_id', 'line_no']) {
        expect(await colPriv('pharmacy_stock_audit_lines', c)).toBe(false);
      }
      for (const table of TABLES) {
        await expect(
          withTenant(app, A.tenant, () => app.query(`DELETE FROM ${table}`)),
        ).rejects.toThrow(/permission denied/);
      }
    });
  });

  describe('a supplier return', () => {
    it('has a unique key per hospital, and checks its words and numbers', async () => {
      const key = `${uniq('ret')}-key`;
      await supplierReturn(A, key);
      await expect(supplierReturn(A, key)).rejects.toThrow(/key_key|duplicate/);
      await supplierReturn(B, key);
      await expect(supplierReturn(A, 'short')).rejects.toThrow(/key_chk/);
      const b = await batchOf(A);
      const r = await supplierReturn(A);
      await expect(returnLine(A, r, b, { qty: 0 })).rejects.toThrow(/qty_chk/);
      await expect(returnLine(A, r, b, { reason: '   ' })).rejects.toThrow(/reason_chk/);
      await returnLine(A, r, b);
      await expect(returnLine(A, r, b, { lineNo: 2 })).rejects.toThrow(/batch_key|duplicate/);
    });

    it('is never edited, not even by the owner', async () => {
      const b = await batchOf(A);
      const r = await supplierReturn(A);
      const l = await returnLine(A, r, b);
      await expect(
        ownerClient.query(`UPDATE pharmacy_supplier_returns SET note = 'x' WHERE id = $1`, [r]),
      ).rejects.toThrow(/never edited/);
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_supplier_return_lines SET quantity_units = 9 WHERE id = $1`,
          [l],
        ),
      ).rejects.toThrow(/never edited/);
    });

    it('cannot point at a batch or a supplier of another hospital', async () => {
      const bB = await batchOf(B);
      const r = await supplierReturn(A);
      await expect(returnLine(A, r, bB)).rejects.toThrow(/foreign key|_fkey/);
      await expect(supplierReturn(A, undefined, B.supplierId)).rejects.toThrow(
        /supplier_fkey|foreign key/,
      );
    });
  });

  describe('a stock audit', () => {
    it('allows one open audit per branch; a finished one makes room', async () => {
      const id = await audit(A);
      await expect(audit(A, 'OPEN', true)).rejects.toThrow(/open_key|duplicate/);
      await setStatus(id, cancelSql, [A.userId]);
      await audit(A);
    });

    it('moves only OPEN to APPROVED or CANCELLED, once, and a finished audit never changes', async () => {
      const a = await audit(B);
      await expect(setStatus(a, `status = 'LOST'`)).rejects.toThrow(/status_chk/);
      await expect(setStatus(a, `status = 'APPROVED'`)).rejects.toThrow(/approved_chk/);
      await expect(
        setStatus(
          a,
          `status = 'APPROVED', approved_by = $2, approved_at = now(), cancelled_by = $2, cancelled_at = now()`,
          [B.userId],
        ),
      ).rejects.toThrow(/cancelled_chk/);
      await expect(
        setStatus(a, `lines_changed = 1, units_plus = 0, units_minus = 0`),
      ).rejects.toThrow(/summary_chk|finished audit/);
      await expect(setStatus(a, `note = 'changed'`)).rejects.toThrow(/never change/);
      await setStatus(a, `status = 'APPROVED', approved_by = $2, approved_at = now()`, [B.userId]);
      // the summary is written once, right after the approval
      await setStatus(a, `lines_changed = 2, units_plus = 3, units_minus = 4`);
      await expect(
        setStatus(a, `lines_changed = 9, units_plus = 9, units_minus = 9`),
      ).rejects.toThrow(/finished audit/);
      await expect(
        setStatus(a, `status = 'OPEN', approved_by = NULL, approved_at = NULL`),
      ).rejects.toThrow(/finished audit|summary_chk|approved_chk/);
      const c = await audit(B, 'CANCELLED');
      await expect(
        setStatus(c, `status = 'OPEN', cancelled_by = NULL, cancelled_at = NULL`),
      ).rejects.toThrow(/finished audit/);
    });

    it('lines are added and counted only while the audit is open; the system quantity never changes', async () => {
      const bA = await batchOf(A);
      const done = await audit(A, 'CANCELLED');
      await expect(auditLine(A, done, bA)).rejects.toThrow(/only while the audit is open/);
      const open = await audit(B);
      const bB = await batchOf(B);
      const line = await auditLine(B, open, bB);
      await ownerClient.query(
        `UPDATE pharmacy_stock_audit_lines SET counted_units = 7, count_system_quantity = 10, counted_by = $2, counted_at = now() WHERE id = $1`,
        [line, B.userId],
      );
      await expect(
        ownerClient.query(`UPDATE pharmacy_stock_audit_lines SET system_units = 99 WHERE id = $1`, [
          line,
        ]),
      ).rejects.toThrow(/only the counted quantity/);
      await expect(
        ownerClient.query(`UPDATE pharmacy_stock_audit_lines SET counted_by = NULL WHERE id = $1`, [
          line,
        ]),
      ).rejects.toThrow(/counted_chk/); // a count carries who and when
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_stock_audit_lines SET counted_units = -1, count_system_quantity = 10, counted_by = $2, counted_at = now() WHERE id = $1`,
          [line, B.userId],
        ),
      ).rejects.toThrow(/counted_chk/);
      await setStatus(open, cancelSql, [B.userId]);
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_stock_audit_lines SET counted_units = 8, count_system_quantity = 10, counted_by = $2, counted_at = now() WHERE id = $1`,
          [line, B.userId],
        ),
      ).rejects.toThrow(/only while the audit is open/);
    });

    it('a count carries the system quantity it was typed against, or neither', async () => {
      const b = await batchOf(A);
      const a = await audit(A);
      const line = await auditLine(A, a, b);
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_stock_audit_lines SET counted_units = 5, counted_by = $2, counted_at = now() WHERE id = $1`,
          [line, A.userId],
        ),
      ).rejects.toThrow(/snapshot_chk/);
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_stock_audit_lines SET count_system_quantity = 10 WHERE id = $1`,
          [line],
        ),
      ).rejects.toThrow(/snapshot_chk/);
      // a negative batch is counted against its negative figure: a negative snapshot is accepted
      // (the count and its snapshot are still set together)
      await ownerClient.query(
        `UPDATE pharmacy_stock_audit_lines SET counted_units = 5, count_system_quantity = -1, counted_by = $2, counted_at = now() WHERE id = $1`,
        [line, A.userId],
      );
      await ownerClient.query(
        `UPDATE pharmacy_stock_audit_lines SET counted_units = 5, count_system_quantity = 10, counted_by = $2, counted_at = now() WHERE id = $1`,
        [line, A.userId],
      );
      // the application login may write the new column, inside its own hospital only
      await withTenant(app, A.tenant, () =>
        app.query(
          `UPDATE pharmacy_stock_audit_lines SET counted_units = 6, count_system_quantity = 11, counted_by = $2, counted_at = now() WHERE id = $1`,
          [line, A.userId],
        ),
      );
      const asB = await withTenant(app, B.tenant, () =>
        app.query(
          `UPDATE pharmacy_stock_audit_lines SET counted_units = 7, count_system_quantity = 12, counted_by = $2, counted_at = now() WHERE id = $1`,
          [line, B.userId],
        ),
      );
      expect(asB.rowCount).toBe(0);
    });

    it('a line cannot point at a batch or an audit of another hospital (composite foreign keys)', async () => {
      const bA = await batchOf(A);
      const bB = await batchOf(B);
      const auditA = await audit(A);
      const auditB = await audit(B);
      // another hospital's batch (or medicine) on my audit
      await expect(auditLine(A, auditA, bB)).rejects.toThrow(/foreign key|_fkey/);
      // my hospital on another hospital's audit
      await expect(auditLine(A, auditB, bA)).rejects.toThrow(
        /foreign key|_fkey|only while the audit is open/,
      );
      // nor can the application login insert such a line as hospital A
      await expect(
        withTenant(app, A.tenant, () =>
          app.query(
            `INSERT INTO pharmacy_stock_audit_lines (id, tenant_id, audit_id, line_no, medicine_id, batch_id, system_units)
             VALUES ($1, $2, $3, 9, $4, $5, 1)`,
            [uniq('al'), A.tenant, auditA, bB.medicineId, bB.id],
          ),
        ),
      ).rejects.toThrow(/foreign key|_fkey/);
    });

    it('a batch appears once on an audit and a line number once', async () => {
      const b = await batchOf(A);
      const other = await batchOf(A);
      const a = await audit(A);
      await auditLine(A, a, b, 1);
      await expect(auditLine(A, a, b, 2)).rejects.toThrow(/batch_key|duplicate/);
      await expect(auditLine(A, a, other, 1)).rejects.toThrow(/line_key|duplicate/);
    });
  });
});
