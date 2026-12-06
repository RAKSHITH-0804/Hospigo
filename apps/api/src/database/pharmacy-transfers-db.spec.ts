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

const TABLES = ['pharmacy_transfers', 'pharmacy_transfer_lines', 'pharmacy_notices'] as const;

/** Pharmacy P1c(a), the database part (hospigo_test): row level security, grants, the confirmation rule, notices. */
describe('pharmacy transfer tables (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(120_000);
  const owner = createOwnerPrisma();
  let app: Client;
  let ownerClient: Client;
  let A: StockWorld;
  let B: StockWorld;

  async function batch(w: StockWorld): Promise<string> {
    const id = uniq('b');
    await ownerClient.query(
      `INSERT INTO pharmacy_stock_batches (id, tenant_id, branch_id, medicine_id, batch_number, expiry_date,
         units_per_pack, packs_per_box, cost_per_pack_paise, mrp_per_pack_paise)
       VALUES ($1, $2, $3, $4, $5, '2035-12-31', 10, 10, 100, 200)`,
      [id, w.tenant, w.main, w.medicines.boxed, uniq('LOT').toUpperCase()],
    );
    return id;
  }
  async function transfer(
    w: StockWorld,
    o: { from?: string; to?: string; status?: string; key?: string; note?: string | null } = {},
  ): Promise<string> {
    const id = uniq('t');
    const status = o.status ?? 'IN_TRANSIT';
    await ownerClient.query(
      `INSERT INTO pharmacy_transfers (id, tenant_id, from_branch_id, to_branch_id, status, note, sent_by,
         received_by, received_at, idempotency_key, request_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        id,
        w.tenant,
        o.from ?? w.main,
        o.to ?? w.second,
        status,
        o.note === undefined ? null : o.note,
        w.userId,
        status === 'IN_TRANSIT' ? null : w.userId,
        status === 'IN_TRANSIT' ? null : new Date(),
        o.key ?? uniq('key') + '-key',
        'h'.repeat(64),
      ],
    );
    return id;
  }
  async function line(w: StockWorld, transferId: string, sent = 5, lineNo = 1): Promise<string> {
    const id = uniq('l');
    await ownerClient.query(
      `INSERT INTO pharmacy_transfer_lines (id, tenant_id, transfer_id, line_no, medicine_id, source_batch_id,
         batch_number, expiry_date, units_per_pack, cost_per_pack_paise, mrp_per_pack_paise, quantity_sent)
       VALUES ($1, $2, $3, $4, $5, $6, 'LOT1', '2035-12-31', 10, 100, 200, $7)`,
      [id, w.tenant, transferId, lineNo, w.medicines.boxed, await batch(w), sent],
    );
    return id;
  }

  beforeAll(async () => {
    A = await makeStockWorld(owner, 'TA');
    B = await makeStockWorld(owner, 'TB');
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
    it('keeps row level security forced on all three tables', async () => {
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
      const t = await transfer(B);
      await line(B, t);
      await ownerClient.query(
        `INSERT INTO pharmacy_notices (id, tenant_id, branch_id, kind) VALUES ($1, $2, $3, 'X')`,
        [uniq('n'), B.tenant, B.main],
      );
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
            `INSERT INTO pharmacy_notices (id, tenant_id, branch_id, kind) VALUES ($1, $2, $3, 'X')`,
            [uniq('n'), B.tenant, B.main],
          ),
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it('the application login reads and adds, and changes only the confirmation and read columns; never deletes; the owner holds all; HQ, patient and security hold nothing', async () => {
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
      for (const c of ['status', 'received_by', 'received_at']) {
        expect(await colPriv('pharmacy_transfers', c)).toBe(true);
      }
      for (const c of ['from_branch_id', 'to_branch_id', 'note', 'sent_by', 'idempotency_key']) {
        expect(await colPriv('pharmacy_transfers', c)).toBe(false);
      }
      expect(await colPriv('pharmacy_transfer_lines', 'quantity_received')).toBe(true);
      expect(await colPriv('pharmacy_transfer_lines', 'quantity_sent')).toBe(false);
      expect(await colPriv('pharmacy_transfer_lines', 'batch_number')).toBe(false);
      expect(await colPriv('pharmacy_notices', 'read_at')).toBe(true);
      expect(await colPriv('pharmacy_notices', 'kind')).toBe(false);
      expect(await colPriv('pharmacy_notices', 'details')).toBe(false);
      for (const table of TABLES) {
        await expect(
          withTenant(app, A.tenant, () => app.query(`DELETE FROM ${table}`)),
        ).rejects.toThrow(/permission denied/);
      }
    });
  });

  describe('rules of a transfer', () => {
    it('checks the branches, the status, the confirmation pair, the note and the key', async () => {
      await expect(transfer(A, { to: A.main })).rejects.toThrow(/branches_chk/);
      await expect(transfer(A, { status: 'DONE' })).rejects.toThrow(/status_chk/);
      await expect(transfer(A, { note: 'x'.repeat(301) })).rejects.toThrow(/note_chk/);
      await expect(transfer(A, { key: 'short' })).rejects.toThrow(/key_chk/);
      await expect(
        ownerClient.query(`UPDATE pharmacy_transfers SET status = 'RECEIVED' WHERE id = $1`, [
          await transfer(A),
        ]),
      ).rejects.toThrow(/received_chk/);
      const key = uniq('same') + '-key';
      await transfer(A, { key });
      await expect(transfer(A, { key })).rejects.toThrow(/duplicate|unique/);
      await transfer(B, { key }); // another hospital may use the same key
    });

    it('a transfer is confirmed once (IN_TRANSIT to RECEIVED) and never changes after that', async () => {
      const id = await transfer(A);
      const confirm = (status: string) =>
        withTenant(app, A.tenant, () =>
          app.query(
            `UPDATE pharmacy_transfers SET status = $2, received_by = $3, received_at = now() WHERE id = $1`,
            [id, status, A.userId],
          ),
        );
      await confirm('RECEIVED_WITH_DIFFERENCE');
      await expect(confirm('RECEIVED')).rejects.toThrow(/confirmed once/);
      await expect(
        ownerClient.query(`UPDATE pharmacy_transfers SET note = 'edited' WHERE id = $1`, [id]),
      ).rejects.toThrow(/confirmed once/);
      const open = await transfer(A);
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_transfers SET note = 'edited', status = 'RECEIVED', received_by = $2, received_at = now() WHERE id = $1`,
          [open, A.userId],
        ),
      ).rejects.toThrow(/only the confirmation columns/);
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_transfers SET status = 'IN_TRANSIT', received_by = NULL, received_at = NULL WHERE id = $1`,
          [open],
        ),
      ).rejects.toThrow(/confirmed once/);
    });

    it('a line is received once, never more than was sent, and its other columns never change', async () => {
      const t = await transfer(A);
      const l = await line(A, t, 5);
      const set = (sql: string, params: unknown[] = []) =>
        withTenant(app, A.tenant, () =>
          app.query(`UPDATE pharmacy_transfer_lines SET ${sql} WHERE id = $1`, [l, ...params]),
        );
      await expect(set('quantity_received = 6')).rejects.toThrow(/received_chk/);
      await expect(set('quantity_received = -1')).rejects.toThrow(/received_chk/);
      await expect(
        ownerClient.query(`UPDATE pharmacy_transfer_lines SET quantity_sent = 9 WHERE id = $1`, [
          l,
        ]),
      ).rejects.toThrow(/only the received quantity/);
      await set('quantity_received = 3');
      await expect(set('quantity_received = 4')).rejects.toThrow(/set once/);
      await expect(line(A, t, 0, 2)).rejects.toThrow(/sent_chk/);
      await expect(line(A, t, 1, 1)).rejects.toThrow(/line_key|duplicate/);
    });
  });

  describe('notices', () => {
    it('only the read mark changes, once; a notice needs a kind and both or neither of reference and reader', async () => {
      const id = uniq('n');
      await ownerClient.query(
        `INSERT INTO pharmacy_notices (id, tenant_id, branch_id, kind, reference_type, reference_id, details)
         VALUES ($1, $2, $3, 'TRANSFER_DIFFERENCE', 'TRANSFER', 'x', '{"unitsShort":4}')`,
        [id, A.tenant, A.main],
      );
      await expect(
        ownerClient.query(
          `INSERT INTO pharmacy_notices (id, tenant_id, branch_id, kind) VALUES ($1, $2, $3, '')`,
          [uniq('n'), A.tenant, A.main],
        ),
      ).rejects.toThrow(/kind_chk/);
      await expect(
        ownerClient.query(
          `INSERT INTO pharmacy_notices (id, tenant_id, branch_id, kind, reference_type) VALUES ($1, $2, $3, 'K', 'TRANSFER')`,
          [uniq('n'), A.tenant, A.main],
        ),
      ).rejects.toThrow(/ref_chk/);
      await expect(
        ownerClient.query(`UPDATE pharmacy_notices SET kind = 'OTHER' WHERE id = $1`, [id]),
      ).rejects.toThrow(/only the read mark/);
      await expect(
        ownerClient.query(`UPDATE pharmacy_notices SET read_at = now() WHERE id = $1`, [id]),
      ).rejects.toThrow(/read_chk/);
      await withTenant(app, A.tenant, () =>
        app.query(`UPDATE pharmacy_notices SET read_by = $2, read_at = now() WHERE id = $1`, [
          id,
          A.userId,
        ]),
      );
      await expect(
        withTenant(app, A.tenant, () =>
          app.query(`UPDATE pharmacy_notices SET read_by = $2, read_at = now() WHERE id = $1`, [
            id,
            A.userId,
          ]),
        ),
      ).rejects.toThrow(/marked read once/);
    });
  });

  describe('hardening: a line changes only while its transfer is in transit', () => {
    it('refuses a change to a line once the transfer is confirmed, for the owner too', async () => {
      const t = await transfer(A);
      const l = await line(A, t, 5);
      const other = await line(A, t, 5, 2);
      // confirm the transfer first (as the header move), leaving a line that was never given a quantity
      await ownerClient.query(
        `UPDATE pharmacy_transfers SET status = 'RECEIVED', received_by = $2, received_at = now() WHERE id = $1`,
        [t, A.userId],
      );
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_transfer_lines SET quantity_received = 5 WHERE id = $1`,
          [l],
        ),
      ).rejects.toThrow(/only while its transfer is in transit/);
      await expect(
        withTenant(app, A.tenant, () =>
          app.query(`UPDATE pharmacy_transfer_lines SET quantity_received = 5 WHERE id = $1`, [
            other,
          ]),
        ),
      ).rejects.toThrow(/only while its transfer is in transit/);
    });

    it('still lets the receiving move go in order: lines first, then the header', async () => {
      const t = await transfer(A);
      const l = await line(A, t, 5);
      await ownerClient.query(
        `UPDATE pharmacy_transfer_lines SET quantity_received = 4 WHERE id = $1`,
        [l],
      );
      await ownerClient.query(
        `UPDATE pharmacy_transfers SET status = 'RECEIVED_WITH_DIFFERENCE', received_by = $2, received_at = now() WHERE id = $1`,
        [t, A.userId],
      );
    });
  });
});
