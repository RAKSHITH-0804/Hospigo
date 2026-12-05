/**
 * @jest-environment node
 */
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { StockEngine, type ReceiptRequest, type StockCtx } from './stock-engine.service';
import { StockEngineError } from './stock-errors';
import { lockMedicineBranch } from './stock-locks';
import { hospitalToday, hospitalZone } from './stock-time';
import { addMedicine, makeStockWorld, plusDays, uniq, type StockWorld } from './stock-fixture';
import {
  asHospital,
  createAppPrisma,
  createOwnerPrisma,
  createTenantDb,
  requireTestDatabaseUrl,
} from '../../../database/db-test.util';

loadEnv({ path: path.resolve(__dirname, '../../../../../../.env') });

// The engine takes the day from its caller, but the database backstop for expired stock uses the real clock, so
// the spec's "today" is the real hospital day (a fixed date went stale the day after it was written).
const TODAY = hospitalToday(new Date(), 'Asia/Kolkata');
const engine = new StockEngine();
/** stock that arrives without a purchase receipt (a transfer in); a PURCHASE always belongs to a receipt */
const receiveIn = (
  tx: Parameters<StockEngine['receive']>[0],
  ctx: StockCtx,
  input: Omit<Parameters<StockEngine['receive']>[2], 'movementType'>,
) => engine.receive(tx, ctx, { ...input, movementType: 'TRANSFER_IN' });

/** Stock engine on hospigo_test, through the application login (row level security on). */
describe('stock engine (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(180_000);
  const owner = createOwnerPrisma();
  const app = createAppPrisma();
  const db = createTenantDb(app);
  let A: StockWorld;
  let B: StockWorld;

  const ctxOf = (w: StockWorld, over: Partial<StockCtx> = {}): StockCtx => ({
    tenantId: w.tenant,
    branchId: w.main,
    userId: w.userId,
    today: TODAY,
    ...over,
  });
  const run = <T>(w: StockWorld, fn: Parameters<typeof db.withTenant<T>>[0]) =>
    asHospital(w.tenant, () => db.withTenant<T>(fn), { userId: w.userId });
  const key = (p = 'k') => `${uniq(p)}-key-xxxx`;
  const codeOf = async (p: Promise<unknown>): Promise<string> => {
    try {
      await p;
    } catch (error) {
      return error instanceof StockEngineError ? error.code : `OTHER:${(error as Error).message}`;
    }
    return 'NO_ERROR';
  };
  /** receives some units of a medicine in a new batch through the engine */
  const stock = (
    w: StockWorld,
    medicineId: string,
    units: number,
    o: { number?: string; expiry?: string; mrp?: number; cost?: number; branch?: string } = {},
  ) =>
    run(w, (tx) =>
      receiveIn(tx, ctxOf(w, { branchId: o.branch ?? w.main }), {
        medicineId,
        batchNumber: o.number ?? uniq('lot').toUpperCase(),
        expiryDate: o.expiry ?? '2030-12-31',
        quantityUnits: units,
        costPerPackPaise: o.cost ?? 1000,
        mrpPerPackPaise: o.mrp ?? 2000,
        idempotencyKey: key('recv'),
      }),
    );
  const onHand = (w: StockWorld, medicineId: string, branch = w.main) =>
    run(w, (tx) => engine.onHand(tx, ctxOf(w, { branchId: branch }), { medicineId }));

  beforeAll(async () => {
    A = await makeStockWorld(owner, 'EA');
    B = await makeStockWorld(owner, 'EB');
  });
  afterAll(async () => {
    await app.$disconnect();
    await owner.$disconnect();
  });

  // ------------------------------------------------------------------------------------------ receive
  describe('receive', () => {
    it('creates the batch on the first receipt, adds to it after, and keeps the first cost on the batch', async () => {
      const med = await addMedicine(owner, A, 10, 10);
      const number = uniq('r1').toUpperCase();
      const first = await stock(A, med, 100, { number, cost: 1000 });
      expect(first).toMatchObject({ batchCreated: true, quantityAfter: 100, replay: false });
      const second = await stock(A, med, 50, { number, cost: 1200 });
      expect(second).toMatchObject({
        batchCreated: false,
        quantityAfter: 150,
        batchId: first.batchId,
      });
      const batch = await owner.pharmacyStockBatch.findUniqueOrThrow({
        where: { id: first.batchId },
      });
      expect(batch.costPerPackPaise).toBe(1000);
      const movements = await owner.pharmacyStockMovement.findMany({
        where: { batchId: first.batchId },
        orderBy: { createdAt: 'asc' },
      });
      expect(movements.map((m) => m.costPerPackPaise).sort()).toEqual([1000, 1200]);
    });

    it('snapshots the pack structure and normalises the batch number', async () => {
      const med = await addMedicine(owner, A, 15, 7);
      const r = await run(A, (tx) =>
        receiveIn(tx, ctxOf(A), {
          medicineId: med,
          batchNumber: '  ab-12/x ',
          expiryDate: '2030-01-31',
          quantityUnits: 5,
          costPerPackPaise: 0,
          mrpPerPackPaise: 10,
          idempotencyKey: key(),
        }),
      );
      const batch = await owner.pharmacyStockBatch.findUniqueOrThrow({ where: { id: r.batchId } });
      expect(batch).toMatchObject({
        batchNumber: 'AB-12/X',
        unitsPerPack: 15,
        packsPerBox: 7,
        costPerPackPaise: 0,
      });
    });

    it('refuses a different MRP or expiry for an existing batch; same MRP with another cost is fine', async () => {
      const med = await addMedicine(owner, A, 10, null);
      const number = uniq('mm').toUpperCase();
      await stock(A, med, 10, { number, mrp: 2000, expiry: '2030-06-30' });
      const again = (o: { mrp?: number; expiry?: string; cost?: number }) =>
        codeOf(
          stock(A, med, 1, {
            number,
            mrp: o.mrp ?? 2000,
            expiry: o.expiry ?? '2030-06-30',
            cost: o.cost,
          }),
        );
      expect(await again({ mrp: 2500 })).toBe('MRP_MISMATCH');
      expect(await again({ expiry: '2031-06-30' })).toBe('EXPIRY_MISMATCH');
      expect(await again({ cost: 777 })).toBe('NO_ERROR');
    });

    it('refuses bad input and expired stock; a cost of zero is allowed; MRP must be above zero', async () => {
      const med = await addMedicine(owner, A, 10, null);
      const base = {
        medicineId: med,
        batchNumber: 'ZZ1',
        expiryDate: '2030-01-01',
        quantityUnits: 1,
        costPerPackPaise: 0,
        mrpPerPackPaise: 5,
      };
      const go = (over: Record<string, unknown>) =>
        codeOf(
          run(A, (tx) =>
            receiveIn(tx, ctxOf(A), { ...base, idempotencyKey: key(), ...over } as never),
          ),
        );
      expect(await go({ quantityUnits: 0 })).toBe('QUANTITY_INVALID');
      expect(await go({ quantityUnits: 1.5 })).toBe('QUANTITY_INVALID');
      expect(await go({ quantityUnits: 1_000_001 })).toBe('QUANTITY_INVALID');
      expect(await go({ mrpPerPackPaise: 0 })).toBe('MONEY_INVALID');
      expect(await go({ costPerPackPaise: -1 })).toBe('MONEY_INVALID');
      expect(await go({ expiryDate: '2030-02-30' })).toBe('EXPIRY_INVALID');
      expect(await go({ batchNumber: 'bad;drop' })).toBe('BATCH_NUMBER_INVALID');
      expect(await go({ expiryDate: '2026-12-03' })).toBe('EXPIRED_STOCK_CANNOT_BE_RECEIVED');
      expect(await go({ idempotencyKey: 'short' })).toBe('KEY_INVALID');
      expect(
        await codeOf(
          run(A, (tx) => engine.receive(tx, ctxOf(A), { ...base, idempotencyKey: key() })),
        ),
      ).toBe('RECEIPT_REQUIRED');
      expect(await go({ medicineId: B.medicines.boxed })).toBe('MEDICINE_NOT_FOUND');
      expect(await go({ batchNumber: 'OK0' })).toBe('NO_ERROR');
    });

    it('the expiry day itself can be received (sellable through that day)', async () => {
      const med = await addMedicine(owner, A, 10, null);
      expect(await codeOf(stock(A, med, 1, { expiry: TODAY }))).toBe('NO_ERROR');
    });

    it('a repeat with the same key does nothing twice; the same key for another thing is refused', async () => {
      const med = await addMedicine(owner, A, 10, null);
      const k = key();
      const input = {
        medicineId: med,
        batchNumber: 'REP1',
        expiryDate: '2030-01-01',
        quantityUnits: 10,
        costPerPackPaise: 5,
        mrpPerPackPaise: 9,
        idempotencyKey: k,
      };
      const first = await run(A, (tx) => receiveIn(tx, ctxOf(A), input));
      const second = await run(A, (tx) => receiveIn(tx, ctxOf(A), input));
      expect(second).toMatchObject({
        replay: true,
        movementId: first.movementId,
        quantityAfter: 10,
      });
      expect((await onHand(A, med)).totalUnits).toBe(10);
      expect(
        await codeOf(run(A, (tx) => receiveIn(tx, ctxOf(A), { ...input, quantityUnits: 11 }))),
      ).toBe('IDEMPOTENCY_KEY_REUSED');
    });

    it('a deactivated medicine and a medicine switched off for the branch cannot be received', async () => {
      const med = await addMedicine(owner, A, 10, null);
      await owner.pharmacyBranchMedicine.create({
        data: { tenantId: A.tenant, branchId: A.second, medicineId: med, enabled: false },
      });
      expect(await codeOf(stock(A, med, 1, { branch: A.second }))).toBe('MEDICINE_OFF_FOR_BRANCH');
      expect(await codeOf(stock(A, med, 1))).toBe('NO_ERROR');
      await owner.medicine.update({ where: { id: med }, data: { active: false } });
      expect(await codeOf(stock(A, med, 1))).toBe('MEDICINE_INACTIVE');
    });

    it('a medicine switched off in the middle of a receipt: the receipt wins or the switch wins, never both', async () => {
      const med = await addMedicine(owner, A, 10, null);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      // the "switch" holds the same advisory lock the real switch takes
      const switcher = run(A, async (tx) => {
        await lockMedicineBranch(tx, A.tenant, A.main, med);
        await gate;
        await tx.pharmacyBranchMedicine.create({
          data: { tenantId: A.tenant, branchId: A.main, medicineId: med, enabled: false },
        });
      });
      await new Promise((r) => setTimeout(r, 300));
      const receiving = codeOf(stock(A, med, 5));
      await new Promise((r) => setTimeout(r, 300));
      release();
      await switcher;
      expect(await receiving).toBe('MEDICINE_OFF_FOR_BRANCH');
      expect((await onHand(A, med)).totalUnits).toBe(0);
    });
  });

  // ------------------------------------------------------------------------------------------ issue
  describe('issue (first expiry first)', () => {
    it('takes from the earliest expiry first, across batches, and returns the allocations', async () => {
      const med = await addMedicine(owner, A, 10, 10);
      const late = await stock(A, med, 50, {
        number: uniq('L').toUpperCase(),
        expiry: '2031-01-31',
      });
      const early = await stock(A, med, 30, {
        number: uniq('E').toUpperCase(),
        expiry: '2027-02-28',
      });
      const r = await run(A, (tx) =>
        engine.issue(tx, ctxOf(A), {
          medicineId: med,
          quantityUnits: 45,
          movementType: 'SALE',
          idempotencyKey: key('s'),
        }),
      );
      expect(r.replay).toBe(false);
      expect(r.allocations.map((a) => [a.batchId, a.quantityUnits])).toEqual([
        [early.batchId, 30],
        [late.batchId, 15],
      ]);
      expect(await onHand(A, med)).toMatchObject({
        totalUnits: 35,
        sellableUnits: 35,
        earliestExpiry: '2030-12-31'.slice(0, 0) + '2031-01-31',
      });
    });

    it('skips expired batches and empty ones; expired stock is not sellable but still counted', async () => {
      const med = await addMedicine(owner, A, 10, null);
      // a backdated receipt (decision 8): received while it was still valid, today it has expired
      await run(A, (tx) =>
        receiveIn(tx, ctxOf(A, { today: '2026-01-01' }), {
          medicineId: med,
          batchNumber: 'OLD',
          expiryDate: '2026-06-30',
          quantityUnits: 40,
          costPerPackPaise: 1,
          mrpPerPackPaise: 2,
          idempotencyKey: key(),
        }),
      );
      await stock(A, med, 5, { expiry: plusDays(TODAY, 30) });
      expect(await onHand(A, med)).toMatchObject({
        sellableUnits: 5,
        expiredUnits: 40,
        totalUnits: 45,
      });
      const r = await run(A, (tx) =>
        engine.issue(tx, ctxOf(A), {
          medicineId: med,
          quantityUnits: 5,
          movementType: 'SALE',
          idempotencyKey: key(),
        }),
      );
      expect(r.allocations).toHaveLength(1);
      expect(
        await codeOf(
          run(A, (tx) =>
            engine.issue(tx, ctxOf(A), {
              medicineId: med,
              quantityUnits: 1,
              movementType: 'SALE',
              idempotencyKey: key(),
            }),
          ),
        ),
      ).toBe('INSUFFICIENT_STOCK');
    });

    it('the expiry day is still sellable; the day after it is not', async () => {
      const med = await addMedicine(owner, A, 10, null);
      await stock(A, med, 3, { expiry: TODAY });
      const sell = (today: string) =>
        codeOf(
          run(A, (tx) =>
            engine.issue(tx, ctxOf(A, { today }), {
              medicineId: med,
              quantityUnits: 1,
              movementType: 'SALE',
              idempotencyKey: key(),
            }),
          ),
        );
      expect(await sell(TODAY)).toBe('NO_ERROR');
      expect(await sell(plusDays(TODAY, 1))).toBe('INSUFFICIENT_STOCK');
    });

    it('not enough stock writes nothing', async () => {
      const med = await addMedicine(owner, A, 10, null);
      const b = await stock(A, med, 4);
      expect(
        await codeOf(
          run(A, (tx) =>
            engine.issue(tx, ctxOf(A), {
              medicineId: med,
              quantityUnits: 5,
              movementType: 'SALE',
              idempotencyKey: key(),
            }),
          ),
        ),
      ).toBe('INSUFFICIENT_STOCK');
      expect((await onHand(A, med)).totalUnits).toBe(4);
      expect(await owner.pharmacyStockMovement.count({ where: { batchId: b.batchId } })).toBe(1);
    });

    it('flags near-expiry batches by the hospital setting', async () => {
      const med = await addMedicine(owner, A, 10, null);
      await stock(A, med, 5, { expiry: plusDays(TODAY, 40) });
      const issue = (days: number) =>
        run(A, (tx) =>
          engine.issue(tx, ctxOf(A, { expiringSoonDays: days }), {
            medicineId: med,
            quantityUnits: 1,
            movementType: 'SALE',
            idempotencyKey: key(),
          }),
        );
      expect((await issue(30)).allocations[0]!.nearExpiry).toBe(false);
      expect((await issue(60)).allocations[0]!.nearExpiry).toBe(true);
    });

    it('a repeat of an issue returns the same allocations and takes nothing more; a changed repeat is refused', async () => {
      const med = await addMedicine(owner, A, 10, null);
      await stock(A, med, 10, { expiry: '2027-03-31' });
      await stock(A, med, 10, { expiry: '2028-03-31' });
      const k = key('s');
      const input = {
        medicineId: med,
        quantityUnits: 15,
        movementType: 'SALE' as const,
        idempotencyKey: k,
      };
      const first = await run(A, (tx) => engine.issue(tx, ctxOf(A), input));
      const second = await run(A, (tx) => engine.issue(tx, ctxOf(A), input));
      expect(second.replay).toBe(true);
      expect(second.allocations).toEqual(first.allocations);
      expect((await onHand(A, med)).totalUnits).toBe(5);
      expect(
        await codeOf(run(A, (tx) => engine.issue(tx, ctxOf(A), { ...input, quantityUnits: 16 }))),
      ).toBe('IDEMPOTENCY_KEY_REUSED');
    });

    it('two sales for the last unit: one succeeds, one is refused cleanly, nothing goes negative', async () => {
      const med = await addMedicine(owner, A, 10, null);
      const b = await stock(A, med, 1);
      const sale = () =>
        codeOf(
          run(A, (tx) =>
            engine.issue(tx, ctxOf(A), {
              medicineId: med,
              quantityUnits: 1,
              movementType: 'SALE',
              idempotencyKey: key('c'),
            }),
          ),
        );
      const results = await Promise.all([sale(), sale()]);
      expect(results.sort()).toEqual(['INSUFFICIENT_STOCK', 'NO_ERROR']);
      expect(
        (await owner.pharmacyStockBatch.findUniqueOrThrow({ where: { id: b.batchId } }))
          .quantityOnHand,
      ).toBe(0);
    });

    it('twenty parallel sales of 3 from 50 units: exactly 16 succeed and the cache equals the movements', async () => {
      const med = await addMedicine(owner, A, 10, null);
      await stock(A, med, 20, { expiry: '2027-01-31' });
      await stock(A, med, 30, { expiry: '2028-01-31' });
      const results = await Promise.all(
        Array.from({ length: 20 }, () =>
          codeOf(
            run(A, (tx) =>
              engine.issue(tx, ctxOf(A), {
                medicineId: med,
                quantityUnits: 3,
                movementType: 'SALE',
                idempotencyKey: key('p'),
              }),
            ),
          ),
        ),
      );
      expect(results.filter((r) => r === 'NO_ERROR')).toHaveLength(16);
      expect(results.filter((r) => r === 'INSUFFICIENT_STOCK')).toHaveLength(4);
      expect((await onHand(A, med)).totalUnits).toBe(2);
      expect(await run(A, (tx) => engine.reconcile(tx, { tenantId: A.tenant }))).toEqual([]);
    });

    it('the same key sent twice at the same moment takes stock once', async () => {
      const med = await addMedicine(owner, A, 10, null);
      await stock(A, med, 10);
      const k = key('same');
      const go = () =>
        run(A, (tx) =>
          engine.issue(tx, ctxOf(A), {
            medicineId: med,
            quantityUnits: 4,
            movementType: 'SALE',
            idempotencyKey: k,
          }),
        );
      const [x, y] = await Promise.all([go(), go()]);
      expect([x.replay, y.replay].sort()).toEqual([false, true]);
      expect((await onHand(A, med)).totalUnits).toBe(6);
    });

    it('a medicine of another hospital or branch has no stock here', async () => {
      const med = await addMedicine(owner, A, 10, null);
      await stock(A, med, 9);
      await stock(A, med, 9, { branch: A.second });
      expect((await onHand(A, med)).totalUnits).toBe(9);
      expect(
        await codeOf(
          run(B, (tx) =>
            engine.issue(tx, ctxOf(B), {
              medicineId: med,
              quantityUnits: 1,
              movementType: 'SALE',
              idempotencyKey: key(),
            }),
          ),
        ),
      ).toBe('INSUFFICIENT_STOCK');
    });
  });

  // ------------------------------------------------------------------------------------------ batch moves
  describe('write-off, supplier return, restore and adjust', () => {
    it('a write-off needs a reason, works on expired stock, and cannot go below zero', async () => {
      const med = await addMedicine(owner, A, 10, null);
      const old = await run(A, (tx) =>
        receiveIn(tx, ctxOf(A, { today: '2026-01-01' }), {
          medicineId: med,
          batchNumber: 'WO1',
          expiryDate: '2026-06-30',
          quantityUnits: 10,
          costPerPackPaise: 1,
          mrpPerPackPaise: 2,
          idempotencyKey: key(),
        }),
      );
      const off = (qty: number, reason: string) =>
        run(A, (tx) =>
          engine.writeOff(tx, ctxOf(A), {
            batchId: old.batchId,
            quantityUnits: qty,
            reason,
            kind: 'WRITE_OFF',
            idempotencyKey: key('w'),
          }),
        );
      expect(await codeOf(off(1, '  '))).toBe('REASON_REQUIRED');
      expect((await off(4, 'expired on shelf')).quantityAfter).toBe(6);
      expect(await codeOf(off(7, 'too many'))).toBe('INSUFFICIENT_STOCK');
    });

    it('a supplier return takes stock from the named batch only', async () => {
      const med = await addMedicine(owner, A, 10, null);
      const b = await stock(A, med, 10);
      const r = await run(A, (tx) =>
        engine.issueFromBatch(tx, ctxOf(A), {
          batchId: b.batchId,
          quantityUnits: 3,
          movementType: 'SUPPLIER_RETURN',
          idempotencyKey: key(),
        }),
      );
      expect(r.quantityAfter).toBe(7);
      expect(
        await codeOf(
          run(B, (tx) =>
            engine.issueFromBatch(tx, ctxOf(B), {
              batchId: b.batchId,
              quantityUnits: 1,
              movementType: 'SUPPLIER_RETURN',
              idempotencyKey: key(),
            }),
          ),
        ),
      ).toBe('BATCH_NOT_FOUND');
    });

    it('restore puts units back into the batches they came from, once', async () => {
      const med = await addMedicine(owner, A, 10, null);
      await stock(A, med, 10, { expiry: '2027-05-31' });
      await stock(A, med, 10, { expiry: '2028-05-31' });
      const sold = await run(A, (tx) =>
        engine.issue(tx, ctxOf(A), {
          medicineId: med,
          quantityUnits: 14,
          movementType: 'SALE',
          idempotencyKey: key(),
        }),
      );
      const k = key('rs');
      const back = () =>
        run(A, (tx) =>
          engine.restore(tx, ctxOf(A), {
            allocations: sold.allocations.map((a) => ({
              batchId: a.batchId,
              quantityUnits: a.quantityUnits,
            })),
            idempotencyKey: k,
          }),
        );
      expect((await back()).replay).toBe(false);
      expect((await back()).replay).toBe(true);
      expect((await onHand(A, med)).totalUnits).toBe(20);
      expect(
        await codeOf(
          run(A, (tx) => engine.restore(tx, ctxOf(A), { allocations: [], idempotencyKey: key() })),
        ),
      ).toBe('QUANTITY_INVALID');
    });

    it('adjust: plus or minus, reason required, never below zero, shown as an ADJUSTMENT movement', async () => {
      const med = await addMedicine(owner, A, 10, null);
      const b = await stock(A, med, 5);
      const adj = (delta: number, reason = 'stock count') =>
        run(A, (tx) =>
          engine.adjust(tx, ctxOf(A), {
            batchId: b.batchId,
            delta,
            reason,
            idempotencyKey: key('a'),
          }),
        );
      expect((await adj(3)).quantityAfter).toBe(8);
      expect((await adj(-8)).quantityAfter).toBe(0);
      expect(await codeOf(adj(-1))).toBe('INSUFFICIENT_STOCK');
      expect(await codeOf(adj(0))).toBe('QUANTITY_INVALID');
      expect(await codeOf(adj(1, '   '))).toBe('REASON_REQUIRED');
      const types = (
        await owner.pharmacyStockMovement.findMany({
          where: { batchId: b.batchId },
          orderBy: { createdAt: 'asc' },
        })
      ).map((m) => m.movementType);
      expect(types).toEqual(['TRANSFER_IN', 'ADJUSTMENT', 'ADJUSTMENT']);
    });
  });

  // ------------------------------------------------------------------------------------------ goods receipt
  describe('receiveGoods', () => {
    const request = (w: StockWorld, over: Partial<ReceiptRequest> = {}): ReceiptRequest => ({
      supplierId: w.supplierId,
      supplierInvoiceNo: uniq('INV-'),
      receivedDate: '2026-12-01',
      idempotencyKey: key('grn'),
      lines: [
        {
          medicineId: w.medicines.fifteen,
          batchNumber: uniq('g').toUpperCase(),
          expiryDate: '2030-12-31',
          enteredUnit: 'BOX',
          enteredQuantity: 4,
          freeQuantity: 0,
          enteredPricePaise: 100_000,
          mrpPerPackPaise: 20_000,
        },
      ],
      ...over,
    });
    const receive = (w: StockWorld, r: ReceiptRequest, today = TODAY) =>
      run(w, (tx) => engine.receiveGoods(tx, ctxOf(w, { today }), r));

    it('a box of 7 strips at Rs 1000, 4 boxes: line total exactly Rs 4000, 4 x 7 x 15 units, snapshot kept', async () => {
      const r = await receive(A, request(A));
      expect(r.replay).toBe(false);
      expect(r.receipt.totalPaise).toBe(400_000);
      expect(r.lines).toHaveLength(1);
      expect(r.lines[0]).toMatchObject({
        enteredUnit: 'BOX',
        enteredQuantity: 4,
        quantityUnits: 420,
        lineTotalPaise: 400_000,
        unitsPerPack: 15,
        packsPerBox: 7,
      });
      expect(r.lines[0]!.costPerPackPaise).toBe(14_286);
      const batch = await owner.pharmacyStockBatch.findUniqueOrThrow({
        where: { id: r.lines[0]!.batchId },
      });
      expect(batch.quantityOnHand).toBe(420);
    });

    it('free goods add stock and no cost', async () => {
      const line = { ...request(A).lines[0]!, freeQuantity: 1 };
      const r = await receive(A, request(A, { lines: [line] }));
      expect(r.receipt.totalPaise).toBe(400_000);
      expect(r.lines[0]).toMatchObject({ paidUnits: 420, freeUnits: 105, quantityUnits: 525 });
    });

    it('a repeat of the same request returns the same receipt and adds no stock; other content on the same key is refused', async () => {
      const req = request(A);
      const first = await receive(A, req);
      const again = await receive(A, req);
      expect(again.replay).toBe(true);
      expect(again.receipt.id).toBe(first.receipt.id);
      expect((await onHand(A, req.lines[0]!.medicineId)).totalUnits).toBeGreaterThanOrEqual(420);
      const batch = await owner.pharmacyStockBatch.findUniqueOrThrow({
        where: { id: first.lines[0]!.batchId },
      });
      expect(batch.quantityOnHand).toBe(420);
      expect(await codeOf(receive(A, { ...req, note: 'different' }))).toBe(
        'IDEMPOTENCY_KEY_REUSED',
      );
    });

    it('the same supplier invoice twice in a financial year is refused, in any case; April starts a new year', async () => {
      const invoice = uniq('SI/').toUpperCase();
      await receive(A, request(A, { supplierInvoiceNo: invoice, receivedDate: '2026-12-01' }));
      expect(
        await codeOf(
          receive(
            A,
            request(A, { supplierInvoiceNo: invoice.toLowerCase(), receivedDate: '2026-12-02' }),
          ),
        ),
      ).toBe('DUPLICATE_INVOICE');
      expect(
        await codeOf(
          receive(A, request(A, { supplierInvoiceNo: ` ${invoice} `, receivedDate: '2026-12-03' })),
        ),
      ).toBe('DUPLICATE_INVOICE');
      expect(
        await codeOf(
          receive(
            A,
            request(A, { supplierInvoiceNo: invoice, receivedDate: '2027-04-01' }),
            '2027-04-02',
          ),
        ),
      ).toBe('NO_ERROR');
      const other = (
        await owner.pharmacySupplier.create({
          data: { tenantId: A.tenant, code: uniq('S'), name: 'Another' },
        })
      ).id;
      expect(
        await codeOf(receive(A, request(A, { supplierId: other, supplierInvoiceNo: invoice }))),
      ).toBe('NO_ERROR');
    });

    it('the same invoice sent twice at the same moment: one receipt', async () => {
      const invoice = uniq('RACE-');
      const go = () =>
        codeOf(receive(A, request(A, { supplierInvoiceNo: invoice, idempotencyKey: key('race') })));
      const results = await Promise.all([go(), go()]);
      expect(results.filter((r) => r === 'NO_ERROR')).toHaveLength(1);
      expect(results.find((r) => r !== 'NO_ERROR')).toMatch(
        /DUPLICATE_INVOICE|IDEMPOTENCY_RACE|OTHER/,
      );
      expect(
        await owner.pharmacyGoodsReceipt.count({
          where: { tenantId: A.tenant, invoiceNoKey: invoice.toLowerCase() },
        }),
      ).toBe(1);
    });

    it('all or nothing: a bad second line leaves no receipt, no batch and no stock', async () => {
      const req = request(A);
      const bad = {
        ...req.lines[0]!,
        medicineId: A.medicines.thirty,
        batchNumber: uniq('g').toUpperCase(),
        enteredUnit: 'BOX' as const,
      };
      const before = await owner.pharmacyGoodsReceipt.count({ where: { tenantId: A.tenant } });
      const batches = await owner.pharmacyStockBatch.count({ where: { tenantId: A.tenant } });
      expect(await codeOf(receive(A, { ...req, lines: [req.lines[0]!, bad] }))).toBe(
        'ENTRY_UNIT_NOT_AVAILABLE',
      );
      expect(await owner.pharmacyGoodsReceipt.count({ where: { tenantId: A.tenant } })).toBe(
        before,
      );
      expect(await owner.pharmacyStockBatch.count({ where: { tenantId: A.tenant } })).toBe(batches);
    });

    it('a late failure in the middle of the movements rolls the whole receipt back', async () => {
      const med = A.medicines.bottle;
      const number = uniq('mm').toUpperCase();
      await stock(A, med, 1, { number, mrp: 500 });
      const req = request(A, {
        lines: [
          {
            medicineId: A.medicines.fifteen,
            batchNumber: uniq('g').toUpperCase(),
            expiryDate: '2030-12-31',
            enteredUnit: 'PACK',
            enteredQuantity: 2,
            freeQuantity: 0,
            enteredPricePaise: 100,
            mrpPerPackPaise: 200,
          },
          {
            medicineId: med,
            batchNumber: number,
            expiryDate: '2030-12-31',
            enteredUnit: 'UNIT',
            enteredQuantity: 2,
            freeQuantity: 0,
            enteredPricePaise: 100,
            mrpPerPackPaise: 999,
          },
        ],
      });
      const before = await owner.pharmacyGoodsReceipt.count({ where: { tenantId: A.tenant } });
      expect(await codeOf(receive(A, req))).toBe('MRP_MISMATCH');
      expect(await owner.pharmacyGoodsReceipt.count({ where: { tenantId: A.tenant } })).toBe(
        before,
      );
      expect(
        await owner.pharmacyGoodsReceiptLine.count({
          where: { tenantId: A.tenant, batchNumber: req.lines[0]!.batchNumber },
        }),
      ).toBe(0);
    });

    it('refuses an empty receipt, a future date, a duplicate batch line, bad numbers, an unknown or inactive supplier', async () => {
      const req = request(A);
      expect(await codeOf(receive(A, { ...req, lines: [] }))).toBe('NO_LINES');
      expect(await codeOf(receive(A, { ...req, receivedDate: plusDays(TODAY, 1) }))).toBe(
        'DATE_INVALID',
      );
      expect(await codeOf(receive(A, { ...req, receivedDate: '2026-02-30' }))).toBe('DATE_INVALID');
      expect(await codeOf(receive(A, { ...req, supplierInvoiceNo: '   ' }))).toBe(
        'INVOICE_INVALID',
      );
      expect(
        await codeOf(
          receive(A, {
            ...req,
            lines: [
              req.lines[0]!,
              { ...req.lines[0]!, batchNumber: ` ${req.lines[0]!.batchNumber.toLowerCase()}` },
            ],
          }),
        ),
      ).toBe('DUPLICATE_BATCH_IN_RECEIPT');
      expect(
        await codeOf(receive(A, { ...req, lines: [{ ...req.lines[0]!, enteredQuantity: 0 }] })),
      ).toBe('QUANTITY_INVALID');
      expect(
        await codeOf(receive(A, { ...req, lines: [{ ...req.lines[0]!, enteredPricePaise: -5 }] })),
      ).toBe('MONEY_INVALID');
      expect(
        await codeOf(
          receive(A, {
            ...req,
            lines: Array.from({ length: 201 }, (_, i) => ({
              ...req.lines[0]!,
              batchNumber: `B${i}`,
            })),
          }),
        ),
      ).toBe('TOO_MANY_LINES');
      expect(await codeOf(receive(A, { ...req, supplierId: B.supplierId }))).toBe(
        'SUPPLIER_NOT_FOUND',
      );
      const inactive = (
        await owner.pharmacySupplier.create({
          data: { tenantId: A.tenant, code: uniq('S'), name: 'Off', active: false },
        })
      ).id;
      expect(await codeOf(receive(A, { ...req, supplierId: inactive }))).toBe('SUPPLIER_INACTIVE');
      expect(
        await codeOf(
          receive(A, { ...req, lines: [{ ...req.lines[0]!, medicineId: B.medicines.boxed }] }),
        ),
      ).toBe('MEDICINE_NOT_FOUND');
    });

    it('the total over the cap is refused', async () => {
      const lines = Array.from({ length: 3 }, (_, i) => ({
        medicineId: A.medicines.thirty,
        batchNumber: `CAP${i}${uniq('x')}`.toUpperCase(),
        expiryDate: '2030-12-31',
        enteredUnit: 'PACK' as const,
        enteredQuantity: 1,
        freeQuantity: 0,
        enteredPricePaise: 1_000_000_000,
        mrpPerPackPaise: 5,
      }));
      expect(await codeOf(receive(A, request(A, { lines })))).toBe('RECEIPT_TOO_LARGE');
    });

    it('a medicine switched off for the branch cannot be received, the whole receipt is refused', async () => {
      const med = await addMedicine(owner, A, 10, null);
      await owner.pharmacyBranchMedicine.create({
        data: { tenantId: A.tenant, branchId: A.main, medicineId: med, enabled: false },
      });
      const req = request(A);
      const line = { ...req.lines[0]!, medicineId: med, enteredUnit: 'PACK' as const };
      const before = await owner.pharmacyGoodsReceipt.count({ where: { tenantId: A.tenant } });
      expect(await codeOf(receive(A, { ...req, lines: [req.lines[0]!, line] }))).toBe(
        'MEDICINE_OFF_FOR_BRANCH',
      );
      expect(await owner.pharmacyGoodsReceipt.count({ where: { tenantId: A.tenant } })).toBe(
        before,
      );
    });

    it('lines and receipts cannot be edited or deleted afterwards, even by the owner', async () => {
      const r = await receive(A, request(A));
      await expect(
        owner.pharmacyGoodsReceiptLine.deleteMany({ where: { receiptId: r.receipt.id } }),
      ).rejects.toThrow(/append-only/);
      await expect(
        owner.pharmacyGoodsReceiptLine.updateMany({
          where: { receiptId: r.receipt.id },
          data: { freeQuantity: 9 },
        }),
      ).rejects.toThrow(/append-only/);
      await expect(
        owner.pharmacyGoodsReceipt.update({ where: { id: r.receipt.id }, data: { note: 'x' } }),
      ).rejects.toThrow(/append-only/);
    });

    it('a receipt of hospital A cannot be read or repeated by hospital B', async () => {
      const req = request(A);
      await receive(A, req);
      // same key in hospital B is a different receipt in a different hospital
      const other = await receive(B, request(B, { idempotencyKey: req.idempotencyKey }));
      expect(other.replay).toBe(false);
      expect(
        await run(B, (tx) =>
          tx.pharmacyGoodsReceipt.count({ where: { supplierInvoiceNo: req.supplierInvoiceNo } }),
        ),
      ).toBe(0);
    });

    it('after all of this, reconcile is empty for both hospitals', async () => {
      expect(await run(A, (tx) => engine.reconcile(tx, { tenantId: A.tenant }))).toEqual([]);
      expect(await run(B, (tx) => engine.reconcile(tx, { tenantId: B.tenant }))).toEqual([]);
    });
  });

  // ------------------------------------------------------------------------------------------ structure lock
  describe('pack structure lock', () => {
    it('once a medicine has a batch its pack structure cannot change, through Prisma either', async () => {
      const med = await addMedicine(owner, A, 10, 4);
      await stock(A, med, 1);
      await expect(
        owner.medicine.update({ where: { id: med }, data: { unitsPerPack: 20 } }),
      ).rejects.toThrow(/pack_structure_locked/);
      await expect(
        owner.medicine.update({ where: { id: med }, data: { packsPerBox: null } }),
      ).rejects.toThrow(/pack_structure_locked/);
      await owner.medicine.update({ where: { id: med }, data: { name: 'Renamed is fine' } });
    });
  });

  describe('hospitalZone (the TypeScript helper)', () => {
    it('a hospital with no OPD settings row gets Asia/Kolkata; a hospital with a row uses its own zone', async () => {
      expect(await owner.opdSettings.findUnique({ where: { tenantId: A.tenant } })).toBeNull();
      expect(await run(A, (tx) => hospitalZone(tx, A.tenant))).toBe('Asia/Kolkata');
      await owner.opdSettings.create({
        data: { tenantId: B.tenant, timezone: 'America/New_York' },
      });
      expect(await run(B, (tx) => hospitalZone(tx, B.tenant))).toBe('America/New_York');
      // still the default for the hospital without a row
      expect(await run(A, (tx) => hospitalZone(tx, A.tenant))).toBe('Asia/Kolkata');
    });
  });
});
