import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import type { Client } from 'pg';
import {
  makeStockWorld,
  uniq,
  type StockWorld,
} from '../modules/pharmacy-stock/engine/stock-fixture';
import { isExpired } from '../modules/pharmacy-stock/engine/stock-expiry';
import { entryFactor, scalePaise } from '../modules/pharmacy-stock/engine/stock-money';
import { financialYearOf, hospitalToday } from '../modules/pharmacy-stock/engine/stock-time';
import {
  createOwnerPrisma,
  createPgClient,
  requireTestDatabaseUrl,
  withTenant,
} from './db-test.util';

loadEnv({ path: path.resolve(__dirname, '../../../../.env') });

const TABLES = [
  'pharmacy_goods_receipts',
  'pharmacy_goods_receipt_lines',
  'pharmacy_stock_batches',
  'pharmacy_stock_movements',
] as const;

/**
 * Pharmacy P1-3, the database part (hospigo_test): row level security, who may do what, append-only, the
 * quantity cache guard, the sign and reason checks, the receipt line arithmetic, the deferred receipt proof, the
 * rules of the movement trigger, the pack structure lock, the reconcile view, and TS/SQL parity.
 */
describe('pharmacy stock tables, rules and triggers (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(180_000);
  const owner = createOwnerPrisma();
  let app: Client;
  let ownerClient: Client;
  let A: StockWorld;
  let B: StockWorld;

  // ------------------------------------------------------------------------------ raw helpers (owner login)
  async function batch(
    w: StockWorld,
    o: {
      medicine?: string;
      branch?: string;
      number?: string;
      expiry?: string;
      upp?: number;
      ppb?: number | null;
      cost?: number;
      mrp?: number;
    } = {},
  ): Promise<string> {
    const id = uniq('b');
    await ownerClient.query(
      `INSERT INTO pharmacy_stock_batches (id, tenant_id, branch_id, medicine_id, batch_number, expiry_date,
         units_per_pack, packs_per_box, cost_per_pack_paise, mrp_per_pack_paise)
       VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8, $9, $10)`,
      [
        id,
        w.tenant,
        o.branch ?? w.main,
        o.medicine ?? w.medicines.boxed,
        o.number ?? uniq('LOT').toUpperCase(),
        o.expiry ?? '2035-12-31',
        o.upp ?? 10,
        o.ppb === undefined ? 10 : o.ppb,
        o.cost ?? 1000,
        o.mrp ?? 2000,
      ],
    );
    return id;
  }
  async function receipt(
    w: StockWorld,
    o: {
      supplier?: string;
      invoice?: string;
      date?: string;
      total?: number;
      fy?: number;
      branch?: string;
    } = {},
  ): Promise<string> {
    const id = uniq('r');
    const date = o.date ?? '2026-12-01';
    const invoice = o.invoice ?? uniq('INV');
    await ownerClient.query(
      `INSERT INTO pharmacy_goods_receipts (id, tenant_id, branch_id, supplier_id, supplier_invoice_no, invoice_no_key,
         financial_year, received_date, total_paise, created_by, idempotency_key, request_hash)
       VALUES ($1, $2, $3, $4, $5, lower($5), $6, $7::date, $8, $9, $10, 'h')`,
      [
        id,
        w.tenant,
        o.branch ?? w.main,
        o.supplier ?? w.supplierId,
        invoice,
        o.fy ?? financialYearOf(date),
        date,
        o.total ?? 0,
        w.userId,
        uniq('key-') + 'xxxxxxxx',
      ],
    );
    return id;
  }
  const mv = (
    w: StockWorld,
    b: { id: string; medicine?: string; branch?: string; upp?: number },
    type: string,
    delta: number,
    extra: {
      reason?: string | null;
      receiptId?: string | null;
      refType?: string | null;
      refId?: string | null;
    } = {},
  ) =>
    ownerClient.query(
      `INSERT INTO pharmacy_stock_movements (id, tenant_id, branch_id, medicine_id, batch_id, movement_type, quantity_delta,
         cost_per_pack_paise, units_per_pack, reason, receipt_id, reference_type, reference_id, created_by, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6::pharmacy_stock_movement_type, $7, 1000, $8, $9, $10, $11, $12, $13, $14)
       RETURNING quantity_after`,
      [
        uniq('m'),
        w.tenant,
        b.branch ?? w.main,
        b.medicine ?? w.medicines.boxed,
        b.id,
        type,
        delta,
        b.upp ?? 10,
        extra.reason ?? null,
        extra.receiptId ?? null,
        extra.refType ?? null,
        extra.refId ?? null,
        w.userId,
        uniq('mkey-') + 'xxxxxxxx',
      ],
    );
  /** a batch with stock in it, put there by an ADJUSTMENT (a PURCHASE needs a full receipt; see the engine spec) */
  async function stocked(
    w: StockWorld,
    qty: number,
    o: Parameters<typeof batch>[1] = {},
  ): Promise<string> {
    const id = await batch(w, o);
    await mv(w, { id, medicine: o.medicine, branch: o.branch, upp: o.upp }, 'ADJUSTMENT', qty, {
      reason: 'fixture',
    });
    return id;
  }
  const qty = async (id: string): Promise<number> =>
    (
      await ownerClient.query(
        `SELECT quantity_on_hand AS q FROM pharmacy_stock_batches WHERE id = $1`,
        [id],
      )
    ).rows[0].q as number;

  beforeAll(async () => {
    A = await makeStockWorld(owner, 'A');
    B = await makeStockWorld(owner, 'B');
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

  // ------------------------------------------------------------------------------------------ RLS and grants
  describe('row level security, privileges and the view', () => {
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

    it('the reconcile view runs with the rights of the CALLER (security_invoker)', async () => {
      const r = await ownerClient.query(
        `SELECT reloptions FROM pg_class WHERE relname = 'pharmacy_stock_reconcile'`,
      );
      expect(r.rows[0].reloptions).toEqual(expect.arrayContaining(['security_invoker=true']));
    });

    it('hospital A sees none of hospital B in any table or the view, and an unset hospital sees nothing', async () => {
      const bBatch = await stocked(B, 5);
      expect(bBatch).toBeTruthy();
      for (const table of [...TABLES, 'pharmacy_stock_reconcile']) {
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
      const asB = await withTenant(
        app,
        B.tenant,
        async () => (await app.query(`SELECT 1 FROM pharmacy_stock_reconcile`)).rowCount,
      );
      expect(asB).toBeGreaterThan(0);
    });

    it('the application login reads and adds only; the owner holds everything; HQ, security and patient hold nothing', async () => {
      const priv = async (role: string, table: string, kind: string) =>
        (
          await ownerClient.query(`SELECT has_table_privilege($1, $2, $3) AS ok`, [
            role,
            table,
            kind,
          ])
        ).rows[0].ok as boolean;
      for (const table of TABLES) {
        expect(await priv('hospigo_app', table, 'SELECT')).toBe(true);
        expect(await priv('hospigo_app', table, 'INSERT')).toBe(true);
        for (const kind of ['UPDATE', 'DELETE', 'TRUNCATE']) {
          expect({ table, kind, ok: await priv('hospigo_app', table, kind) }).toEqual({
            table,
            kind,
            ok: false,
          });
        }
        for (const kind of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
          expect({ table, kind, ok: await priv('hospigo_owner', table, kind) }).toEqual({
            table,
            kind,
            ok: true,
          });
        }
      }
      expect(await priv('hospigo_app', 'pharmacy_stock_reconcile', 'SELECT')).toBe(true);
      const roles = (
        await ownerClient.query(`SELECT rolname FROM pg_roles WHERE rolname = ANY($1)`, [
          ['hospigo_hq', 'hospigo_security', 'hospigo_patient'],
        ])
      ).rows.map((r) => r.rolname as string);
      expect(roles).toEqual(expect.arrayContaining(['hospigo_hq', 'hospigo_security']));
      for (const role of roles) {
        for (const table of [...TABLES, 'pharmacy_stock_reconcile']) {
          for (const kind of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
            expect({ role, table, kind, ok: await priv(role, table, kind) }).toEqual({
              role,
              table,
              kind,
              ok: false,
            });
          }
        }
      }
    });

    it('a real HQ connection is refused on every table', async () => {
      const hq = createPgClient('hq');
      await hq.connect();
      try {
        for (const table of TABLES) {
          await expect(hq.query(`SELECT 1 FROM ${table}`)).rejects.toThrow(/permission denied/);
        }
      } finally {
        await hq.end();
      }
    });

    it('direct writes into another hospital are refused as the application login', async () => {
      await expect(
        withTenant(app, A.tenant, () =>
          app.query(
            `INSERT INTO pharmacy_stock_batches (id, tenant_id, branch_id, medicine_id, batch_number, expiry_date, units_per_pack, cost_per_pack_paise, mrp_per_pack_paise)
             VALUES ($1, $2, $3, $4, 'X1', '2035-01-01', 10, 100, 200)`,
            [uniq('x'), B.tenant, B.main, B.medicines.boxed],
          ),
        ),
      ).rejects.toThrow();
      await expect(
        withTenant(app, null, () =>
          app.query(
            `INSERT INTO pharmacy_stock_batches (id, tenant_id, branch_id, medicine_id, batch_number, expiry_date, units_per_pack, cost_per_pack_paise, mrp_per_pack_paise)
             VALUES ($1, $2, $3, $4, 'X2', '2035-01-01', 10, 100, 200)`,
            [uniq('x'), A.tenant, A.main, A.medicines.boxed],
          ),
        ),
      ).rejects.toThrow(/tenant mismatch|row-level security/);
    });
  });

  // ------------------------------------------------------------------------------------------ append-only, cache guard
  describe('append-only and the quantity cache', () => {
    it('movements, receipts and lines cannot be updated, deleted or truncated, even by the owner', async () => {
      const id = await stocked(A, 4);
      const movement = (
        await ownerClient.query(`SELECT id FROM pharmacy_stock_movements WHERE batch_id = $1`, [id])
      ).rows[0].id as string;
      await expect(
        ownerClient.query(`UPDATE pharmacy_stock_movements SET reason = 'x' WHERE id = $1`, [
          movement,
        ]),
      ).rejects.toThrow(/append-only/);
      await expect(
        ownerClient.query(`DELETE FROM pharmacy_stock_movements WHERE id = $1`, [movement]),
      ).rejects.toThrow(/append-only/);
      await expect(ownerClient.query(`TRUNCATE pharmacy_stock_movements`)).rejects.toThrow(
        /cannot be truncated|truncate/i,
      );
      await ownerClient.query('BEGIN');
      try {
        const r = await receipt(A);
        await ownerClient.query('SAVEPOINT a');
        await expect(
          ownerClient.query(`UPDATE pharmacy_goods_receipts SET note = 'x' WHERE id = $1`, [r]),
        ).rejects.toThrow(/append-only/);
        await ownerClient.query('ROLLBACK TO SAVEPOINT a');
        await expect(
          ownerClient.query(`DELETE FROM pharmacy_goods_receipts WHERE id = $1`, [r]),
        ).rejects.toThrow(/append-only/);
        await ownerClient.query('ROLLBACK TO SAVEPOINT a');
        await expect(
          ownerClient.query(`TRUNCATE pharmacy_goods_receipts CASCADE`),
        ).rejects.toThrow();
      } finally {
        await ownerClient.query('ROLLBACK');
      }
      await expect(ownerClient.query(`TRUNCATE pharmacy_goods_receipt_lines`)).rejects.toThrow();
      await expect(
        ownerClient.query(`DELETE FROM pharmacy_stock_batches WHERE id = $1`, [id]),
      ).rejects.toThrow(/append-only/);
      await expect(ownerClient.query(`TRUNCATE pharmacy_stock_batches CASCADE`)).rejects.toThrow();
    });

    it('a batch is born empty and its identity never changes', async () => {
      await expect(
        ownerClient.query(
          `INSERT INTO pharmacy_stock_batches (id, tenant_id, branch_id, medicine_id, batch_number, expiry_date, units_per_pack, cost_per_pack_paise, mrp_per_pack_paise, quantity_on_hand)
           VALUES ($1, $2, $3, $4, 'FULL1', '2035-01-01', 10, 100, 200, 50)`,
          [uniq('x'), A.tenant, A.main, A.medicines.boxed],
        ),
      ).rejects.toThrow(/starts empty/);
      const id = await batch(A);
      for (const set of [
        `expiry_date = '2036-01-01'`,
        `mrp_per_pack_paise = 5`,
        `cost_per_pack_paise = 5`,
        `batch_number = 'NEWNAME'`,
        `units_per_pack = 20`,
        `branch_id = '${A.second}'`,
      ]) {
        await expect(
          ownerClient.query(`UPDATE pharmacy_stock_batches SET ${set} WHERE id = $1`, [id]),
        ).rejects.toThrow(/cannot be changed|violates|constraint/);
      }
    });

    it('the quantity cache cannot be edited by hand: not as the application login, not by the owner, and not with the flag set', async () => {
      const id = await stocked(A, 10);
      await expect(
        ownerClient.query(
          `UPDATE pharmacy_stock_batches SET quantity_on_hand = 999 WHERE id = $1`,
          [id],
        ),
      ).rejects.toThrow(/maintained by stock movements/);
      // setting the flag from a plain session does not help: the trigger depth is checked too
      await ownerClient.query('BEGIN');
      try {
        await ownerClient.query(`SELECT set_config('hospigo.stock_update', 'on', true)`);
        await expect(
          ownerClient.query(
            `UPDATE pharmacy_stock_batches SET quantity_on_hand = 999 WHERE id = $1`,
            [id],
          ),
        ).rejects.toThrow(/maintained by stock movements/);
      } finally {
        await ownerClient.query('ROLLBACK');
      }
      await expect(
        withTenant(app, A.tenant, () =>
          app.query(`UPDATE pharmacy_stock_batches SET quantity_on_hand = 999 WHERE id = $1`, [id]),
        ),
      ).rejects.toThrow(/maintained by stock movements/);
      // the application login may LOCK a batch row (a column-level grant on the cache), never write it
      await withTenant(app, A.tenant, () =>
        app.query(`SELECT id FROM pharmacy_stock_batches WHERE id = $1 FOR UPDATE`, [id]),
      );
      expect(await qty(id)).toBe(10);
    });

    it('the application login cannot write the quantity even after setting the flag, and cannot touch identity, cost, MRP, expiry or pack columns', async () => {
      const id = await stocked(A, 10);
      // (a) the flag from the application login: the trigger depth check still refuses
      await expect(
        withTenant(app, A.tenant, async () => {
          await app.query(`SELECT set_config('hospigo.stock_update', 'on', true)`);
          await app.query(
            `UPDATE pharmacy_stock_batches SET quantity_on_hand = 999 WHERE id = $1`,
            [id],
          );
        }),
      ).rejects.toThrow(/maintained by stock movements/);
      // (b) every other column: refused by privilege (no column grant), before any trigger
      for (const set of [
        `expiry_date = '2036-01-01'`,
        `mrp_per_pack_paise = 5`,
        `cost_per_pack_paise = 5`,
        `batch_number = 'NEWNAME'`,
        `units_per_pack = 20`,
        `packs_per_box = 3`,
        `branch_id = '${A.second}'`,
        `medicine_id = '${A.medicines.thirty}'`,
        `tenant_id = '${B.tenant}'`,
        `id = 'other-id'`,
        `created_at = now()`,
      ]) {
        await expect(
          withTenant(app, A.tenant, () =>
            app.query(`UPDATE pharmacy_stock_batches SET ${set} WHERE id = $1`, [id]),
          ),
        ).rejects.toThrow(/permission denied/);
      }
      expect(await qty(id)).toBe(10);
    });

    it('a movement changes the cache by exactly its quantity and records the balance after', async () => {
      const id = await stocked(A, 10);
      expect((await mv(A, { id }, 'SALE', -3)).rows[0].quantity_after).toBe(7);
      expect(
        (await mv(A, { id }, 'ADJUSTMENT', 5, { reason: 'count' })).rows[0].quantity_after,
      ).toBe(12);
      expect(await qty(id)).toBe(12);
    });

    it('below zero only from a sale shortfall: a short SALE is allowed, every other movement that would go below zero is refused and changes nothing', async () => {
      const id = await stocked(A, 2);
      // a lowering adjustment, a write-off and a transfer out still refuse
      await expect(mv(A, { id }, 'ADJUSTMENT', -3, { reason: 'x' })).rejects.toThrow(
        /not enough stock/,
      );
      await expect(mv(A, { id }, 'WRITE_OFF', -3, { reason: 'x' })).rejects.toThrow(
        /not enough stock/,
      );
      expect(await qty(id)).toBe(2);
      // the sale shortfall is allowed and is recorded as one SALE movement for the full quantity
      expect((await mv(A, { id }, 'SALE', -3)).rows[0].quantity_after).toBe(-1);
      expect(await qty(id)).toBe(-1);
      // a batch that is already negative: another short sale goes further down
      expect((await mv(A, { id }, 'SALE', -2)).rows[0].quantity_after).toBe(-3);
      // stock added to a negative batch offsets it (a receipt, a return, a raise)
      expect(
        (await mv(A, { id }, 'ADJUSTMENT', 5, { reason: 'offset' })).rows[0].quantity_after,
      ).toBe(2);
      // a lowering movement that would take a NEGATIVE batch lower is still refused
      const id2 = await stocked(A, 1);
      await mv(A, { id: id2 }, 'SALE', -3);
      await expect(mv(A, { id: id2 }, 'ADJUSTMENT', -1, { reason: 'x' })).rejects.toThrow(
        /not enough stock/,
      );
      expect(await qty(id2)).toBe(-2);
      // the cache itself can still never be written directly
      await expect(
        ownerClient.query(`UPDATE pharmacy_stock_batches SET quantity_on_hand = -1 WHERE id = $1`, [
          id,
        ]),
      ).rejects.toThrow();
    });

    it('a failed movement does not leave the cache flag on for the rest of the transaction', async () => {
      const id = await stocked(A, 2);
      await ownerClient.query('BEGIN');
      try {
        await ownerClient.query('SAVEPOINT s1');
        await expect(mv(A, { id }, 'ADJUSTMENT', -9, { reason: 'x' })).rejects.toThrow(
          /not enough stock/,
        );
        await ownerClient.query('ROLLBACK TO SAVEPOINT s1');
        expect(
          (await ownerClient.query(`SELECT current_setting('hospigo.stock_update', true) AS f`))
            .rows[0].f ?? 'off',
        ).not.toBe('on');
        await expect(
          ownerClient.query(
            `UPDATE pharmacy_stock_batches SET quantity_on_hand = 50 WHERE id = $1`,
            [id],
          ),
        ).rejects.toThrow(/maintained by stock movements/);
      } finally {
        await ownerClient.query('ROLLBACK');
      }
    });
  });

  // ------------------------------------------------------------------------------------------ checks on movements
  describe('sign, reason, receipt and reference checks of a movement', () => {
    it('the sign follows the type', async () => {
      const id = await stocked(A, 20);
      for (const [type, delta] of [
        ['SALE', 2],
        ['EXPIRED', 2],
        ['WRITE_OFF', 2],
        ['SUPPLIER_RETURN', 2],
        ['TRANSFER_OUT', 2],
        ['RETURN', -2],
        ['TRANSFER_IN', -2],
        ['PURCHASE', -2],
      ] as const) {
        await expect(
          mv(A, { id }, type, delta, { reason: 'x', receiptId: null }),
        ).rejects.toThrow();
      }
      for (const [type, delta] of [
        ['SALE', -1],
        ['EXPIRED', -1],
        ['WRITE_OFF', -1],
        ['SUPPLIER_RETURN', -1],
        ['TRANSFER_OUT', -1],
        ['RETURN', 1],
        ['ADJUSTMENT', 1],
        ['ADJUSTMENT', -1],
      ] as const) {
        await mv(A, { id }, type, delta, { reason: 'because' });
      }
      await expect(mv(A, { id }, 'SALE', 0)).rejects.toThrow();
    });

    it('an adjustment and a write-off need a written reason; a purchase needs a receipt', async () => {
      const id = await stocked(A, 20);
      await expect(mv(A, { id }, 'ADJUSTMENT', 1, { reason: null })).rejects.toThrow();
      await expect(mv(A, { id }, 'ADJUSTMENT', 1, { reason: '   ' })).rejects.toThrow();
      await expect(mv(A, { id }, 'WRITE_OFF', -1, { reason: null })).rejects.toThrow();
      await expect(mv(A, { id }, 'PURCHASE', 1, { receiptId: null })).rejects.toThrow();
    });

    it('the open reference is both parts or neither', async () => {
      const id = await stocked(A, 20);
      await expect(
        mv(A, { id }, 'SALE', -1, { refType: 'SALE_LINE', refId: null }),
      ).rejects.toThrow();
      await expect(mv(A, { id }, 'SALE', -1, { refType: null, refId: 'abc' })).rejects.toThrow();
      await mv(A, { id }, 'SALE', -1, { refType: 'SALE_LINE', refId: 'line-1' });
    });

    it('the idempotency key is unique per hospital', async () => {
      const id = await stocked(A, 20);
      const key = uniq('same-key-') + 'xxxxxxxx';
      const insert = (tenant: StockWorld) =>
        ownerClient.query(
          `INSERT INTO pharmacy_stock_movements (id, tenant_id, branch_id, medicine_id, batch_id, movement_type, quantity_delta, cost_per_pack_paise, units_per_pack, created_by, idempotency_key)
           VALUES ($1, $2, $3, $4, $5, 'SALE', -1, 1, 10, $6, $7)`,
          [uniq('m'), tenant.tenant, tenant.main, tenant.medicines.boxed, id, tenant.userId, key],
        );
      await insert(A);
      await expect(insert(A)).rejects.toThrow(/duplicate key|unique/);
    });
  });

  // ------------------------------------------------------------------------------------------ no crossing
  describe('nothing crosses a branch or a hospital', () => {
    it('a movement must name the branch and medicine of its batch', async () => {
      const id = await batch(A);
      await expect(
        mv(A, { id, branch: A.second }, 'ADJUSTMENT', 1, { reason: 'x' }),
      ).rejects.toThrow();
      await expect(
        mv(A, { id, medicine: A.medicines.fifteen }, 'ADJUSTMENT', 1, { reason: 'x' }),
      ).rejects.toThrow();
      await expect(mv(A, { id, upp: 99 }, 'ADJUSTMENT', 1, { reason: 'x' })).rejects.toThrow(
        /pack structure/,
      );
    });

    it('a batch cannot use a branch or a medicine of another hospital', async () => {
      await expect(batch(A, { branch: B.main })).rejects.toThrow();
      await expect(batch(A, { medicine: B.medicines.boxed })).rejects.toThrow();
    });

    it('a receipt cannot use a supplier or a branch of another hospital', async () => {
      await expect(receipt(A, { supplier: B.supplierId })).rejects.toThrow();
      await expect(receipt(A, { branch: B.main })).rejects.toThrow();
    });

    it('one batch per number, medicine and branch (case-insensitive by construction); the same number is fine elsewhere', async () => {
      const number = uniq('DUP').toUpperCase();
      await batch(A, { number });
      await expect(batch(A, { number })).rejects.toThrow(/duplicate key|unique/);
      await batch(A, { number, branch: A.second });
      await batch(A, { number, medicine: A.medicines.fifteen, upp: 15, ppb: 7 });
      await expect(
        ownerClient.query(
          `INSERT INTO pharmacy_stock_batches (id, tenant_id, branch_id, medicine_id, batch_number, expiry_date, units_per_pack, cost_per_pack_paise, mrp_per_pack_paise)
           VALUES ($1, $2, $3, $4, 'lower case', '2035-01-01', 10, 100, 200)`,
          [uniq('x'), A.tenant, A.main, A.medicines.boxed],
        ),
      ).rejects.toThrow(/number_chk|violates check/);
    });
  });

  // ------------------------------------------------------------------------------------------ rules of the trigger
  describe('rules of the movement trigger', () => {
    it('expired stock cannot be sold or transferred out, but can be written off, expired, returned to the supplier or adjusted', async () => {
      const id = await stocked(A, 20, { expiry: '2020-01-31' });
      await expect(mv(A, { id }, 'SALE', -1)).rejects.toThrow(/expired stock cannot be issued/);
      await expect(mv(A, { id }, 'TRANSFER_OUT', -1)).rejects.toThrow(
        /expired stock cannot be issued/,
      );
      await mv(A, { id }, 'WRITE_OFF', -1, { reason: 'expired' });
      await mv(A, { id }, 'EXPIRED', -1);
      await mv(A, { id }, 'SUPPLIER_RETURN', -1);
      await mv(A, { id }, 'ADJUSTMENT', -1, { reason: 'count' });
      expect(await qty(id)).toBe(16);
    });

    it('new stock cannot be added for a deactivated medicine or one switched off for the branch; RETURN and issuing still work', async () => {
      const medicine = (
        await owner.medicine.create({
          data: { tenantId: A.tenant, code: uniq('RULE'), name: 'Rule medicine', unitsPerPack: 10 },
        })
      ).id;
      const id = await batch(A, { medicine });
      const withReceipt = async (type: 'PURCHASE' | 'TRANSFER_IN') => {
        await ownerClient.query('BEGIN');
        try {
          const r = await receipt(A);
          await mv(A, { id, medicine }, type, 5, { receiptId: type === 'PURCHASE' ? r : null });
        } finally {
          await ownerClient.query('ROLLBACK');
        }
      };
      await owner.medicine.update({ where: { id: medicine }, data: { active: false } });
      await expect(withReceipt('PURCHASE')).rejects.toThrow(/deactivated medicine/);
      await expect(withReceipt('TRANSFER_IN')).rejects.toThrow(/deactivated medicine/);
      await owner.medicine.update({ where: { id: medicine }, data: { active: true } });
      await owner.pharmacyBranchMedicine.create({
        data: { tenantId: A.tenant, branchId: A.main, medicineId: medicine, enabled: false },
      });
      await expect(withReceipt('PURCHASE')).rejects.toThrow(/switched off for this branch/);
      // other kinds of movement are not blocked
      await mv(A, { id, medicine }, 'ADJUSTMENT', 3, { reason: 'count' });
      await mv(A, { id, medicine }, 'RETURN', 1);
      await mv(A, { id, medicine }, 'SALE', -2);
      expect(await qty(id)).toBe(2);
    });

    it('the pack structure of a medicine with stock cannot change; a medicine without stock may change; name and loose flag are free', async () => {
      const withStock = (
        await owner.medicine.create({
          data: {
            tenantId: A.tenant,
            code: uniq('LOCK'),
            name: 'Locked',
            unit: 'TABLET',
            unitsPerPack: 10,
            packsPerBox: 4,
            canBeSoldLoose: true,
          },
        })
      ).id;
      const free = (
        await owner.medicine.create({
          data: {
            tenantId: A.tenant,
            code: uniq('FREE'),
            name: 'Free',
            unit: 'TABLET',
            unitsPerPack: 10,
            packsPerBox: 4,
          },
        })
      ).id;
      await batch(A, { medicine: withStock, upp: 10, ppb: 4 });
      for (const set of [
        `units_per_pack = 20`,
        `packs_per_box = 5`,
        `packs_per_box = NULL`,
        `unit = 'CAPSULE'`,
      ]) {
        await expect(
          ownerClient.query(`UPDATE medicines SET ${set} WHERE id = $1`, [withStock]),
        ).rejects.toThrow(/pack_structure_locked/);
      }
      await ownerClient.query(
        `UPDATE medicines SET name = 'Renamed', can_be_sold_loose = false, pack_unit = 'STRIP', reorder_level = 9 WHERE id = $1`,
        [withStock],
      );
      await ownerClient.query(
        `UPDATE medicines SET units_per_pack = 20, packs_per_box = 5, unit = 'CAPSULE' WHERE id = $1`,
        [free],
      );
      // writing the same values is not a change
      await ownerClient.query(
        `UPDATE medicines SET units_per_pack = 10, packs_per_box = 4, unit = 'TABLET' WHERE id = $1`,
        [withStock],
      );
    });
  });

  // ------------------------------------------------------------------------------------------ receipts and lines
  describe('receipt lines: the arithmetic of the database', () => {
    type Line = Partial<{
      unit: 'BOX' | 'PACK' | 'UNIT';
      entered: number;
      free: number;
      upp: number;
      ppb: number | null;
      paid: number;
      freeUnits: number;
      qtyUnits: number;
      price: number;
      total: number;
      cost: number;
      mrp: number;
    }>;
    async function probe(l: Line): Promise<string | null> {
      const upp = l.upp ?? 10;
      const ppb = l.ppb === undefined ? 7 : l.ppb;
      const unit = l.unit ?? 'BOX';
      const factor = unit === 'BOX' ? (ppb ?? 0) * upp : unit === 'PACK' ? upp : 1;
      const entered = l.entered ?? 4;
      const free = l.free ?? 0;
      const paid = l.paid ?? entered * factor;
      const freeUnits = l.freeUnits ?? free * factor;
      const qtyUnits = l.qtyUnits ?? paid + freeUnits;
      const price = l.price ?? 100_000;
      const total = l.total ?? entered * price;
      const cost = l.cost ?? scalePaise(total, upp, Math.max(qtyUnits, 1));
      await ownerClient.query('BEGIN');
      try {
        await ownerClient.query(
          `CREATE TEMP TABLE line_probe (LIKE pharmacy_goods_receipt_lines INCLUDING CONSTRAINTS) ON COMMIT DROP`,
        );
        await ownerClient.query(
          `INSERT INTO line_probe (id, tenant_id, receipt_id, line_no, medicine_id, batch_id, movement_id, batch_number, expiry_date,
             entered_unit, entered_quantity, free_quantity, units_per_pack, packs_per_box, paid_units, free_units, quantity_units,
             entered_price_paise, line_total_paise, cost_per_pack_paise, mrp_per_pack_paise)
           VALUES ('l', 't', 'r', 1, 'm', 'b', 'mv', 'LOT', '2035-01-01', $1::pharmacy_entry_unit, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            unit,
            entered,
            free,
            upp,
            ppb,
            paid,
            freeUnits,
            qtyUnits,
            price,
            total,
            cost,
            l.mrp ?? 20_000,
          ],
        );
        return null;
      } catch (error) {
        return (error as Error).message;
      } finally {
        await ownerClient.query('ROLLBACK');
      }
    }

    it('accepts a consistent line entered as a box, a pack or a unit, with or without free goods', async () => {
      expect(await probe({})).toBeNull();
      expect(await probe({ unit: 'PACK', entered: 12, price: 5_000 })).toBeNull();
      expect(await probe({ unit: 'UNIT', entered: 25, price: 333 })).toBeNull();
      expect(await probe({ unit: 'BOX', entered: 4, free: 1 })).toBeNull();
      expect(await probe({ unit: 'BOX', entered: 0, free: 2, price: 0 })).toBeNull();
      expect(await probe({ unit: 'PACK', entered: 1_000_000 / 10, price: 1 })).toBeNull();
    });

    it('a box of 7 strips at Rs 1000, 4 boxes: exactly Rs 4000, 280 units, a strip costs 14286 paise', async () => {
      expect(await probe({ unit: 'BOX', entered: 4, price: 100_000, upp: 10, ppb: 7 })).toBeNull();
      expect(await probe({ unit: 'BOX', entered: 4, price: 100_000, total: 399_999 })).toMatch(
        /total_chk/,
      );
      expect(await probe({ unit: 'BOX', entered: 4, price: 100_000, cost: 14_285 })).toMatch(
        /cost_chk/,
      );
    });

    it('refuses units that do not match the entry unit, the free units, the total or the cost', async () => {
      expect(await probe({ paid: 279 })).toMatch(/units_chk/);
      expect(await probe({ unit: 'PACK', entered: 3, paid: 31 })).toMatch(/units_chk/);
      expect(await probe({ unit: 'UNIT', entered: 3, paid: 30 })).toMatch(/units_chk/);
      expect(await probe({ free: 1, freeUnits: 0 })).toMatch(/units_chk/);
      expect(await probe({ qtyUnits: 281 })).toMatch(/units_chk/);
      expect(await probe({ total: 1 })).toMatch(/total_chk/);
      expect(await probe({ cost: 1 })).toMatch(/cost_chk/);
    });

    it('refuses a BOX without a box level, nothing at all, a negative price, a zero MRP and a line over the cap', async () => {
      expect(await probe({ unit: 'BOX', ppb: null, paid: 0, qtyUnits: 0 })).toMatch(
        /structure_chk|entered_chk|units_chk/,
      );
      expect(await probe({ entered: 0, free: 0, paid: 0, qtyUnits: 0, total: 0, cost: 0 })).toMatch(
        /entered_chk|units_chk/,
      );
      expect(await probe({ price: -1, total: -4, cost: 1 })).toMatch(/total_chk|chk/);
      expect(await probe({ mrp: 0 })).toMatch(/mrp_chk/);
      expect(await probe({ unit: 'UNIT', entered: 1_000_001, price: 1 })).toMatch(/units_chk/);
    });
  });

  describe('receipts: the deferred proof at commit, invoices and financial years', () => {
    it('refuses at commit a receipt with no line', async () => {
      await ownerClient.query('BEGIN');
      await receipt(A, { total: 0 });
      await expect(ownerClient.query('COMMIT')).rejects.toThrow(/at least one line/);
    });

    it('the same supplier invoice number twice in one financial year is refused, in any case; the next year is allowed', async () => {
      const invoice = uniq('INV/').toUpperCase();
      await ownerClient.query('BEGIN');
      await receipt(A, { invoice, date: '2026-04-01' });
      await ownerClient.query('SET CONSTRAINTS ALL DEFERRED');
      await ownerClient.query('ROLLBACK');
      // duplicates are checked by the unique index: insert twice outside the deferred proof using a temporary table
      const dup = async (second: { invoice: string; date: string; supplier?: string }) => {
        await ownerClient.query('BEGIN');
        try {
          await ownerClient.query('SET CONSTRAINTS ALL DEFERRED');
          await receipt(A, { invoice, date: '2026-05-10' });
          await receipt(A, second);
        } finally {
          await ownerClient.query('ROLLBACK');
        }
      };
      await expect(dup({ invoice, date: '2026-06-01' })).rejects.toThrow(
        /invoice_fy_key|duplicate key/,
      );
      await expect(dup({ invoice: invoice.toLowerCase(), date: '2027-03-31' })).rejects.toThrow(
        /invoice_fy_key|duplicate key/,
      );
      await dup({ invoice, date: '2027-04-01' }); // the next financial year
      const other = (
        await owner.pharmacySupplier.create({
          data: { tenantId: A.tenant, code: uniq('S'), name: 'Other supplier' },
        })
      ).id;
      await dup({ invoice, date: '2026-06-01', supplier: other }); // another supplier
    });

    it('the stored financial year must match the date', async () => {
      await expect(receipt(A, { date: '2026-03-31', fy: 2026 })).rejects.toThrow(/fy_chk/);
      await expect(receipt(A, { date: '2026-04-01', fy: 2025 })).rejects.toThrow(/fy_chk/);
    });
  });

  describe('pharmacy settings', () => {
    it('one row per hospital, days between 1 and 730, no delete for the application login, isolated by hospital', async () => {
      const insert = (tenant: string, days: number) =>
        ownerClient.query(
          `INSERT INTO pharmacy_settings (id, tenant_id, expiring_soon_days, updated_at) VALUES ($1, $2, $3, now())`,
          [uniq('ps'), tenant, days],
        );
      await expect(insert(A.tenant, 0)).rejects.toThrow(/expiring_soon_days_chk/);
      await expect(insert(A.tenant, 731)).rejects.toThrow(/expiring_soon_days_chk/);
      await insert(A.tenant, 730);
      await expect(insert(A.tenant, 30)).rejects.toThrow(/duplicate key|unique/);
      const asB = await withTenant(
        app,
        B.tenant,
        async () =>
          (await app.query(`SELECT 1 FROM pharmacy_settings WHERE tenant_id = $1`, [A.tenant]))
            .rowCount,
      );
      expect(asB).toBe(0);
      await expect(
        withTenant(app, A.tenant, () => app.query(`DELETE FROM pharmacy_settings`)),
      ).rejects.toThrow(/permission denied/);
    });
  });

  // ------------------------------------------------------------------------------------------ reconcile
  describe('reconcile', () => {
    it('is empty after normal movements and shows a difference if the cache were ever tampered with', async () => {
      const id = await stocked(A, 10);
      await mv(A, { id }, 'SALE', -4);
      const clean = await ownerClient.query(
        `SELECT difference FROM pharmacy_stock_reconcile WHERE batch_id = $1`,
        [id],
      );
      expect(clean.rows).toEqual([{ difference: 0 }]);
      await ownerClient.query('BEGIN');
      try {
        await ownerClient.query(
          `ALTER TABLE pharmacy_stock_batches DISABLE TRIGGER pharmacy_stock_batches_bu`,
        );
        await ownerClient.query(
          `UPDATE pharmacy_stock_batches SET quantity_on_hand = quantity_on_hand + 3 WHERE id = $1`,
          [id],
        );
        const dirty = await ownerClient.query(
          `SELECT quantity_on_hand, movements_sum, difference FROM pharmacy_stock_reconcile WHERE batch_id = $1`,
          [id],
        );
        expect(dirty.rows).toEqual([{ quantity_on_hand: 9, movements_sum: 6, difference: 3 }]);
      } finally {
        await ownerClient.query('ROLLBACK');
      }
      expect(await qty(id)).toBe(6);
    });
  });

  // ------------------------------------------------------------------------------------------ parity with TypeScript
  describe('TypeScript and SQL agree', () => {
    const sql = async (text: string, params: unknown[]) =>
      (await ownerClient.query(text, params)).rows[0].v as string | boolean | number | null;

    it('pharmacy_scale_paise equals scalePaise on 600 random values and the edges', async () => {
      let seed = 12345;
      const rand = (n: number) => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed % n;
      };
      const cases: Array<[number, number, number]> = [
        [0, 1, 1],
        [1, 1, 2],
        [1, 1, 3],
        [2_147_483_647, 100_000, 1_000_000],
        [100_000, 10, 70],
        [999, 7, 9],
      ];
      for (let i = 0; i < 600; i += 1)
        cases.push([rand(2_000_000_000), 1 + rand(100_000), 1 + rand(1_000_000)]);
      for (const [a, n, d] of cases) {
        const v = await sql(
          `SELECT pharmacy_scale_paise($1::bigint, $2::bigint, $3::bigint)::text AS v`,
          [a, n, d],
        );
        expect({ a, n, d, v: Number(v) }).toEqual({ a, n, d, v: scalePaise(a, n, d) });
      }
    });

    it('pharmacy_entry_factor equals entryFactor', async () => {
      for (const [unit, upp, ppb] of [
        ['BOX', 10, 7],
        ['PACK', 15, 7],
        ['UNIT', 30, null],
        ['BOX', 1, 4],
      ] as const) {
        const v = await sql(
          `SELECT pharmacy_entry_factor($1::pharmacy_entry_unit, $2::int, $3::int)::text AS v`,
          [unit, upp, ppb],
        );
        expect(Number(v)).toBe(entryFactor(unit, { unitsPerPack: upp, packsPerBox: ppb }));
      }
    });

    it('pharmacy_financial_year equals financialYearOf for every month of two years', async () => {
      for (const year of [2026, 2027]) {
        for (let month = 1; month <= 12; month += 1) {
          for (const day of ['01', '15', month === 2 ? '28' : '30']) {
            const date = `${year}-${String(month).padStart(2, '0')}-${day}`;
            const v = await sql(`SELECT pharmacy_financial_year($1::date)::text AS v`, [date]);
            expect({ date, v: Number(v) }).toEqual({ date, v: financialYearOf(date) });
          }
        }
      }
    });

    it('pharmacy_is_expired equals isExpired in the hospital day around midnight, in two time zones', async () => {
      const moments = [
        '2026-12-31T18:29:59Z',
        '2026-12-31T18:30:00Z',
        '2026-12-31T18:30:01Z',
        '2026-12-31T00:00:00Z',
        '2027-01-01T04:59:59Z',
        '2027-01-01T05:00:00Z',
        '2026-12-30T23:59:59Z',
        '2027-01-01T12:00:00Z',
      ];
      for (const zone of ['Asia/Kolkata', 'America/New_York', 'UTC']) {
        for (const at of moments) {
          for (const expiry of ['2026-12-30', '2026-12-31', '2027-01-01']) {
            const v = await sql(`SELECT pharmacy_is_expired($1::date, $2::timestamptz, $3) AS v`, [
              expiry,
              at,
              zone,
            ]);
            expect({ zone, at, expiry, v }).toEqual({
              zone,
              at,
              expiry,
              v: isExpired(expiry, hospitalToday(new Date(at), zone)),
            });
          }
        }
      }
    });

    it('the pack expiry date itself is still sellable, and the day after (23:59:59 and 00:00:00 hospital time) it is not', async () => {
      // 31 Dec 2026, Asia/Kolkata: last second is 18:29:59Z
      expect(
        await sql(
          `SELECT pharmacy_is_expired('2026-12-31', '2026-12-31T18:29:59Z', 'Asia/Kolkata') AS v`,
          [],
        ),
      ).toBe(false);
      expect(
        await sql(
          `SELECT pharmacy_is_expired('2026-12-31', '2026-12-31T18:30:00Z', 'Asia/Kolkata') AS v`,
          [],
        ),
      ).toBe(true);
    });

    it('the hospital zone is the OPD settings zone, or Asia/Kolkata when the hospital has no row', async () => {
      expect(await sql(`SELECT pharmacy_zone($1) AS v`, [B.tenant])).toBe('Asia/Kolkata');
      await owner.opdSettings.create({
        data: { tenantId: B.tenant, timezone: 'America/New_York' },
      });
      expect(await sql(`SELECT pharmacy_zone($1) AS v`, [B.tenant])).toBe('America/New_York');
      expect(await sql(`SELECT pharmacy_zone($1) AS v`, [A.tenant])).toBe('Asia/Kolkata');
    });
  });
});
