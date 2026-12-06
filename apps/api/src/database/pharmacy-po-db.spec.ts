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
  'pharmacy_purchase_orders',
  'pharmacy_purchase_order_lines',
  'pharmacy_po_receipt_lines',
  'pharmacy_po_counters',
] as const;

/** Pharmacy P1b, the database part (hospigo_test): row level security, grants, status moves, over-receipt, counters. */
describe('pharmacy purchase order tables (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(120_000);
  const owner = createOwnerPrisma();
  let app: Client;
  let ownerClient: Client;
  let A: StockWorld;
  let B: StockWorld;

  async function order(
    w: StockWorld,
    o: { number?: string; status?: string } = {},
  ): Promise<string> {
    const id = uniq('po');
    const status = o.status ?? 'DRAFT';
    const sent = ['SENT', 'PART_RECEIVED', 'RECEIVED'].includes(status);
    await ownerClient.query(
      `INSERT INTO pharmacy_purchase_orders (id, tenant_id, branch_id, supplier_id, number, financial_year, status,
         created_by, sent_by, sent_at, cancelled_by, cancelled_at, idempotency_key, request_hash)
       VALUES ($1, $2, $3, $4, $5, 2026, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        id,
        w.tenant,
        w.main,
        w.supplierId,
        o.number ?? uniq('PO/'),
        status,
        w.userId,
        sent ? w.userId : null,
        sent ? new Date() : null,
        status === 'CANCELLED' ? w.userId : null,
        status === 'CANCELLED' ? new Date() : null,
        `${id}-key`,
        'h'.repeat(64),
      ],
    );
    return id;
  }
  async function orderLine(
    w: StockWorld,
    poId: string,
    o: { lineNo?: number; medicine?: string; units?: number; removed?: boolean } = {},
  ): Promise<string> {
    const id = uniq('pl');
    await ownerClient.query(
      `INSERT INTO pharmacy_purchase_order_lines (id, tenant_id, po_id, line_no, medicine_id, entered_unit,
         entered_quantity, ordered_units, removed)
       VALUES ($1, $2, $3, $4, $5, 'UNIT', $6, $6, $7)`,
      [
        id,
        w.tenant,
        poId,
        o.lineNo ?? 1,
        o.medicine ?? w.medicines.boxed,
        o.units ?? 10,
        o.removed ?? false,
      ],
    );
    return id;
  }
  /** A real goods receipt line for a medicine (made by the engine). */
  async function receiptLine(w: StockWorld, medicineId: string, packs = 1): Promise<string> {
    const result = await owner.$transaction((tx) =>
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
              enteredQuantity: packs,
              freeQuantity: 0,
              enteredPricePaise: 1000,
              mrpPerPackPaise: 2000,
            },
          ],
        },
      ),
    );
    const row = await owner.pharmacyGoodsReceiptLine.findFirstOrThrow({
      where: { tenantId: w.tenant, receiptId: result.receipt.id },
    });
    return row.id;
  }
  const link = (w: StockWorld, poLineId: string, receiptLineId: string, qty: number) =>
    ownerClient.query(
      `INSERT INTO pharmacy_po_receipt_lines (id, tenant_id, po_line_id, receipt_line_id, quantity_units)
       VALUES ($1, $2, $3, $4, $5)`,
      [uniq('lk'), w.tenant, poLineId, receiptLineId, qty],
    );

  beforeAll(async () => {
    A = await makeStockWorld(owner, 'PA');
    B = await makeStockWorld(owner, 'PB');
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
      const po = await order(B);
      const pl = await orderLine(B, po);
      await link(B, pl, await receiptLine(B, B.medicines.boxed), 1);
      await ownerClient.query(
        `INSERT INTO pharmacy_po_counters (id, tenant_id, financial_year, last_number) VALUES ($1, $2, 2026, 1)`,
        [uniq('c'), B.tenant],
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
            `INSERT INTO pharmacy_po_counters (id, tenant_id, financial_year, last_number) VALUES ($1, $2, 2027, 1)`,
            [uniq('c'), B.tenant],
          ),
        ),
      ).rejects.toThrow(/row-level security/);
    });

    it('the application login reads, adds and changes only the named columns; never deletes; the owner holds all; HQ, patient and security hold nothing', async () => {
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
      for (const c of [
        'status',
        'note',
        'expected_date',
        'supplier_id',
        'sent_at',
        'cancelled_at',
        'approved_at',
      ]) {
        expect(await colPriv('pharmacy_purchase_orders', c)).toBe(true);
      }
      for (const c of ['number', 'branch_id', 'created_by', 'financial_year', 'tenant_id']) {
        expect(await colPriv('pharmacy_purchase_orders', c)).toBe(false);
      }
      expect(await colPriv('pharmacy_purchase_order_lines', 'removed')).toBe(true);
      expect(await colPriv('pharmacy_purchase_order_lines', 'po_id')).toBe(false);
      expect(await colPriv('pharmacy_purchase_order_lines', 'line_no')).toBe(false);
      expect(await colPriv('pharmacy_po_counters', 'last_number')).toBe(true);
      expect(await colPriv('pharmacy_po_counters', 'financial_year')).toBe(false);
      expect(await colPriv('pharmacy_po_receipt_lines', 'quantity_units')).toBe(false);
      for (const table of TABLES) {
        await expect(
          withTenant(app, A.tenant, () => app.query(`DELETE FROM ${table}`)),
        ).rejects.toThrow(/permission denied/);
      }
    });
  });

  describe('an order', () => {
    it('has a unique number per hospital (another hospital may reuse it) and checks its words', async () => {
      const number = uniq('PO/');
      await order(A, { number });
      await expect(order(A, { number })).rejects.toThrow(/number_key|duplicate/);
      await order(B, { number });
      await expect(order(A, { status: 'LOST' })).rejects.toThrow(/status_chk/);
      await expect(order(A, { number: '' })).rejects.toThrow(/number_chk/);
      await expect(
        ownerClient.query(`UPDATE pharmacy_purchase_orders SET sent_by = $2 WHERE id = $1`, [
          await order(A),
          A.userId,
        ]),
      ).rejects.toThrow(/sent_chk/);
    });

    it('the status moves only along the allowed paths and a finished order never changes', async () => {
      const move = (id: string, set: string, params: unknown[] = []) =>
        ownerClient.query(`UPDATE pharmacy_purchase_orders SET ${set} WHERE id = $1`, [
          id,
          ...params,
        ]);
      const sentSet = `status = 'SENT', sent_by = $2, sent_at = now()`;
      const draft = await order(A);
      await expect(
        move(draft, `status = 'RECEIVED', sent_by = $2, sent_at = now()`, [A.userId]),
      ).rejects.toThrow(/cannot move from DRAFT to RECEIVED/);
      await expect(
        move(draft, `status = 'PART_RECEIVED', sent_by = $2, sent_at = now()`, [A.userId]),
      ).rejects.toThrow(/cannot move/);
      await move(draft, `status = 'PENDING_APPROVAL'`);
      await move(draft, `status = 'DRAFT'`); // sent back
      await move(draft, `status = 'PENDING_APPROVAL'`);
      await move(draft, sentSet, [A.userId]);
      await expect(move(draft, `status = 'DRAFT', sent_by = NULL, sent_at = NULL`)).rejects.toThrow(
        /cannot move from SENT/,
      );
      await move(draft, `status = 'PART_RECEIVED'`);
      await expect(move(draft, `status = 'SENT'`)).rejects.toThrow(/cannot move/);
      await move(draft, `status = 'RECEIVED'`);
      await expect(move(draft, `status = 'PART_RECEIVED'`)).rejects.toThrow(/finished order/);
      const open = await order(A);
      await move(open, `status = 'CANCELLED', cancelled_by = $2, cancelled_at = now()`, [A.userId]);
      await expect(move(open, `status = 'DRAFT'`)).rejects.toThrow(/finished order/);
    });

    it('only a draft is edited; the number, branch and creator never change', async () => {
      const draft = await order(A);
      await ownerClient.query(
        `UPDATE pharmacy_purchase_orders SET note = 'x', expected_date = '2026-12-31' WHERE id = $1`,
        [draft],
      );
      await expect(
        ownerClient.query(`UPDATE pharmacy_purchase_orders SET number = 'N' WHERE id = $1`, [
          draft,
        ]),
      ).rejects.toThrow(/never change/);
      await expect(
        ownerClient.query(`UPDATE pharmacy_purchase_orders SET branch_id = $2 WHERE id = $1`, [
          draft,
          A.second,
        ]),
      ).rejects.toThrow(/never change/);
      const out = await order(A, { status: 'SENT' });
      await expect(
        ownerClient.query(`UPDATE pharmacy_purchase_orders SET note = 'edited' WHERE id = $1`, [
          out,
        ]),
      ).rejects.toThrow(/only a draft/);
    });
  });

  describe('lines and receipts', () => {
    it('lines are added and changed only while the order is a draft; a medicine is on an order once unless its line was removed', async () => {
      const po = await order(A);
      const first = await orderLine(A, po, { lineNo: 1 });
      await expect(orderLine(A, po, { lineNo: 2 })).rejects.toThrow(/medicine_key|duplicate/);
      await ownerClient.query(
        `UPDATE pharmacy_purchase_order_lines SET removed = true WHERE id = $1`,
        [first],
      );
      await orderLine(A, po, { lineNo: 2 }); // the same medicine again, as a new line
      await expect(orderLine(A, po, { lineNo: 2, medicine: A.medicines.fifteen })).rejects.toThrow(
        /line_key|duplicate/,
      );
      await expect(
        ownerClient.query(`UPDATE pharmacy_purchase_order_lines SET line_no = 9 WHERE id = $1`, [
          first,
        ]),
      ).rejects.toThrow(/keeps its order/);
      await expect(
        orderLine(A, po, { lineNo: 3, medicine: A.medicines.thirty, units: 0 }),
      ).rejects.toThrow(/qty_chk/);
      await ownerClient.query(
        `UPDATE pharmacy_purchase_orders SET status = 'SENT', sent_by = $2, sent_at = now() WHERE id = $1`,
        [po, A.userId],
      );
      await expect(orderLine(A, po, { lineNo: 4, medicine: A.medicines.bottle })).rejects.toThrow(
        /only while the order is a draft/,
      );
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_purchase_order_lines SET ordered_units = 99, entered_quantity = 99 WHERE id = $1`,
          [first],
        ),
      ).rejects.toThrow(/only while the order is a draft/);
    });

    it('a line never receives more than was ordered, only for its own medicine, and a receipt line is linked once', async () => {
      const po = await order(A);
      const pl = await orderLine(A, po, { units: 25, medicine: A.medicines.boxed });
      await ownerClient.query(
        `UPDATE pharmacy_purchase_orders SET status = 'SENT', sent_by = $2, sent_at = now() WHERE id = $1`,
        [po, A.userId],
      );
      const r1 = await receiptLine(A, A.medicines.boxed, 1);
      const r2 = await receiptLine(A, A.medicines.boxed, 1);
      const r3 = await receiptLine(A, A.medicines.boxed, 1);
      const other = await receiptLine(A, A.medicines.fifteen, 1);
      await link(A, pl, r1, 10);
      await link(A, pl, r2, 10);
      await expect(link(A, pl, r3, 6)).rejects.toThrow(/more than was ordered/);
      await link(A, pl, r3, 5); // exactly the rest
      await expect(link(A, pl, r3, 1)).rejects.toThrow(
        /receipt_key|duplicate|more than was ordered/,
      );
      await expect(link(A, pl, other, 1)).rejects.toThrow(/another medicine|more than was ordered/);
    });

    it("a link to a removed line, an empty link and another hospital's receipt line are refused", async () => {
      const po = await order(A);
      const gone = await orderLine(A, po, { removed: true });
      const rl = await receiptLine(A, A.medicines.boxed, 1);
      await expect(link(A, gone, rl, 1)).rejects.toThrow(/does not exist/);
      const live = await orderLine(A, await order(A), { medicine: A.medicines.boxed, units: 50 });
      await expect(link(A, live, rl, 0)).rejects.toThrow(/qty_chk/);
      const foreign = await receiptLine(B, B.medicines.boxed, 1);
      await expect(link(A, live, foreign, 1)).rejects.toThrow();
    });

    it('an order with goods received cannot be cancelled', async () => {
      const po = await order(A);
      const pl = await orderLine(A, po, { units: 50, medicine: A.medicines.boxed });
      await ownerClient.query(
        `UPDATE pharmacy_purchase_orders SET status = 'SENT', sent_by = $2, sent_at = now() WHERE id = $1`,
        [po, A.userId],
      );
      await link(A, pl, await receiptLine(A, A.medicines.boxed, 1), 10);
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_purchase_orders SET status = 'CANCELLED', cancelled_by = $2, cancelled_at = now() WHERE id = $1`,
          [po, A.userId],
        ),
      ).rejects.toThrow(/goods received cannot be cancelled/);
    });
  });

  describe('counters and settings', () => {
    it('one counter per hospital and year, and the number format setting is checked', async () => {
      const add = (w: StockWorld, year: number, n: number) =>
        ownerClient.query(
          `INSERT INTO pharmacy_po_counters (id, tenant_id, financial_year, last_number) VALUES ($1, $2, $3, $4)`,
          [uniq('c'), w.tenant, year, n],
        );
      await add(A, 2040, 1);
      await expect(add(A, 2040, 2)).rejects.toThrow(/year_key|duplicate/);
      await add(B, 2040, 1);
      await expect(add(A, 2041, 0)).rejects.toThrow(/number_chk/);
      const set = (format: string) =>
        ownerClient.query(
          `INSERT INTO pharmacy_settings (id, tenant_id, po_number_format, updated_at) VALUES ($1, $2, $3, now())
           ON CONFLICT (tenant_id) DO UPDATE SET po_number_format = EXCLUDED.po_number_format`,
          [uniq('ps'), A.tenant, format],
        );
      for (const bad of ['PO', 'PO/{FY}', 'PO SEQ {SEQ}', 'x'.repeat(41), 'PO/{SEQ}é']) {
        await expect(set(bad)).rejects.toThrow(/po_number_format_chk/);
      }
      await set('ORD-{SEQ:4}/{FY}');
      const dflt = await ownerClient.query(
        `INSERT INTO pharmacy_settings (id, tenant_id, updated_at) VALUES ($1, $2, now()) RETURNING po_requires_approval, po_number_format`,
        [uniq('ps'), B.tenant],
      );
      expect(dflt.rows[0]).toEqual({
        po_requires_approval: false,
        po_number_format: 'PO/{FY}/{SEQ}',
      });
    });
  });

  describe('hardening: receipt links are append-only; the key of an order', () => {
    it('a receipt link is never changed, deleted or truncated, owner included', async () => {
      const po = await order(A);
      const pl = await orderLine(A, po);
      await ownerClient.query(
        `UPDATE pharmacy_purchase_orders SET status = 'SENT', sent_by = $2, sent_at = now() WHERE id = $1`,
        [po, A.userId],
      );
      const rl = await receiptLine(A, A.medicines.boxed);
      await link(A, pl, rl, 1);
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_po_receipt_lines SET quantity_units = 2 WHERE po_line_id = $1`,
          [pl],
        ),
      ).rejects.toThrow(/never changed or deleted/);
      await expect(
        ownerClient.query(`DELETE FROM pharmacy_po_receipt_lines WHERE po_line_id = $1`, [pl]),
      ).rejects.toThrow(/never changed or deleted/);
      await expect(ownerClient.query(`TRUNCATE pharmacy_po_receipt_lines`)).rejects.toThrow(
        /cannot be truncated/,
      );
      const left = await ownerClient.query(
        `SELECT quantity_units FROM pharmacy_po_receipt_lines WHERE po_line_id = $1`,
        [pl],
      );
      expect(left.rows).toEqual([{ quantity_units: 1 }]);
    });

    it('an order has a key unique per hospital, a request hash, and neither ever changes', async () => {
      const id = await order(A);
      const row = (
        await ownerClient.query(
          `SELECT idempotency_key, request_hash FROM pharmacy_purchase_orders WHERE id = $1`,
          [id],
        )
      ).rows[0];
      await expect(
        ownerClient.query(
          `INSERT INTO pharmacy_purchase_orders (id, tenant_id, branch_id, supplier_id, number, financial_year, created_by, idempotency_key, request_hash)
           VALUES ($1, $2, $3, $4, $5, 2026, $6, $7, $8)`,
          [
            uniq('po'),
            A.tenant,
            A.main,
            A.supplierId,
            uniq('PO/'),
            A.userId,
            row.idempotency_key,
            'h'.repeat(64),
          ],
        ),
      ).rejects.toThrow(/idempotency_key|duplicate/);
      // another hospital may use the same key
      await ownerClient.query(
        `INSERT INTO pharmacy_purchase_orders (id, tenant_id, branch_id, supplier_id, number, financial_year, created_by, idempotency_key, request_hash)
         VALUES ($1, $2, $3, $4, $5, 2026, $6, $7, $8)`,
        [
          uniq('po'),
          B.tenant,
          B.main,
          B.supplierId,
          uniq('PO/'),
          B.userId,
          row.idempotency_key,
          'h'.repeat(64),
        ],
      );
      await expect(
        ownerClient.query(
          `INSERT INTO pharmacy_purchase_orders (id, tenant_id, branch_id, supplier_id, number, financial_year, created_by, idempotency_key, request_hash)
           VALUES ($1, $2, $3, $4, $5, 2026, $6, 'short', $7)`,
          [uniq('po'), A.tenant, A.main, A.supplierId, uniq('PO/'), A.userId, 'h'.repeat(64)],
        ),
      ).rejects.toThrow(/key_chk/);
      await expect(
        ownerClient.query(
          `INSERT INTO pharmacy_purchase_orders (id, tenant_id, branch_id, supplier_id, number, financial_year, created_by, idempotency_key, request_hash)
           VALUES ($1, $2, $3, $4, $5, 2026, $6, $7, 'tooshort')`,
          [
            uniq('po'),
            A.tenant,
            A.main,
            A.supplierId,
            uniq('PO/'),
            A.userId,
            uniq('k') + '-key-xx',
          ],
        ),
      ).rejects.toThrow(/hash_chk/);
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_purchase_orders SET idempotency_key = 'changed-key-0001' WHERE id = $1`,
          [id],
        ),
      ).rejects.toThrow(/identity, number and creator never change/);
      await expect(
        ownerClient.query(`UPDATE pharmacy_purchase_orders SET request_hash = $2 WHERE id = $1`, [
          id,
          'f'.repeat(64),
        ]),
      ).rejects.toThrow(/identity, number and creator never change/);
    });
  });
});
