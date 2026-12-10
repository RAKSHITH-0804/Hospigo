import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb, type TenantTx } from '../../database/tenant-db';
import { Prisma } from '../../generated/prisma';
import { AccessService } from '../access/access.service';
import { StockEngine, type StockCtx } from '../pharmacy-stock/engine/stock-engine.service';
import { lockMedicineBranch } from '../pharmacy-stock/engine/stock-locks';
import { shortfallVerdict } from '../pharmacy-stock/engine/stock-negative';
import { financialYearOf, hospitalToday, hospitalZone } from '../pharmacy-stock/engine/stock-time';
import {
  PharmacyErrorCode,
  invalid,
  notFound,
  parsed,
  pharmacyError,
} from '../pharmacy-stock/pharmacy-errors';
import type { PharmacyActor } from '../pharmacy-stock/pharmacy-medicines.service';
import { asHttp } from '../pharmacy-stock/pharmacy-stock-api.errors';
import {
  PHARMACY_MODULE_CODE,
  PHARMACY_PERMISSION as P,
} from '../pharmacy-stock/pharmacy-stock.config';
import { PHARMACY_BILLING_CONFIG as C } from './pharmacy-billing.config';
import { isSellableBatch, minSellableExpiry } from './pharmacy-expiry-window';
import { PharmacyNumbering } from './pharmacy-numbering';
import { shiftForMoney } from './pharmacy-shift-scope';
import {
  divRound,
  listAmount,
  listUnitPrice,
  roundBill,
  splitGst,
  unitsOfLevel,
  type UnitLevel,
} from './pharmacy-sale-pricing';
import { applyDiscounts, type AppliedOffer } from './pharmacy-discounts';
import { SALE_LIMITS, parseSale, type SaleInput } from './pharmacy-sales.rules';

const conflictAt = (reason: string, extra?: Record<string, unknown>): never => {
  throw pharmacyError(409, PharmacyErrorCode.CONFLICT, { reason, ...(extra ?? {}) });
};
const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const likeOf = (q: string): string => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const PAGE = 25;

export const SALE_AUDIT = {
  sale: { action: 'PHARMACY_SALE_CREATE', entityType: 'pharmacy_sales' },
} as const;

type Allocation = {
  inputIndex: number;
  medicine: {
    id: string;
    name: string;
    manufacturer: string | null;
    hsnCode: string | null;
    schedule: string;
    form: string | null;
    gstRateBp: number;
  };
  batch: {
    id: string;
    batchNumber: string;
    expiryDate: string;
    unitsPerPack: number;
    packsPerBox: number | null;
    mrpPerPackPaise: number;
    quantityOnHand: number;
  };
  unit: UnitLevel;
  levelUnits: number;
  quantityEntered: number;
  quantityUnits: number;
  /** Units of this line that go out as STOCK NOT YET ENTERED (the batch goes negative); 0 for a normal line. */
  shortfallUnits: number;
  listAmountPaise: number;
  priceChanged: boolean;
  originalUnitPricePaise: number | null;
  enteredUnitPricePaise: number | null;
  priceChangeReason: string | null;
  amountPaise: number;
  taxablePaise: number;
  gstPaise: number;
  lineTotalPaise: number;
  discountPaise: number;
  discountReason: string | null;
  offerId: string | null;
  prescriptionItemId: string | null;
  nearExpiry: boolean;
};

type Settings = {
  roundingMode: 'NONE' | 'NEAREST' | 'DOWN';
  gstOnDiscountedPrice: boolean;
  defaultExpiryStopMonths: number;
  expiringSoonDays: number;
  allowOfferStacking: boolean;
};

export type Plan = {
  allocations: Allocation[];
  totals: {
    mrpTotalPaise: number;
    discountPaise: number;
    taxablePaise: number;
    gstPaise: number;
    roundOffPaise: number;
    totalPaise: number;
  };
  settings: Settings;
  offer: AppliedOffer | null;
  today: string;
};

/**
 * Pharmacy Part 10: the counter. A quote prices a basket without writing anything; a sale writes the bill, its lines,
 * the stock movements, the payments and the register entries in ONE transaction and answers the same bill when the
 * same Idempotency-Key is sent again. Hospital, branch and user come from the token only.
 */
@Injectable()
export class PharmacySalesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly engine: StockEngine,
    private readonly numbering: PharmacyNumbering,
    private readonly access: AccessService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private can(actor: PharmacyActor, code: string) {
    return this.access.can(code, actor.branchId, PHARMACY_MODULE_CODE);
  }

  private async settingsOf(tx: TenantTx, tenantId: string): Promise<Settings> {
    const row = await tx.pharmacySettings.findUnique({ where: { tenantId } });
    return {
      roundingMode: (row?.roundingMode as Settings['roundingMode']) ?? 'NONE',
      gstOnDiscountedPrice: row?.gstOnDiscountedPrice ?? true,
      defaultExpiryStopMonths: row?.defaultExpiryStopMonths ?? 3,
      expiringSoonDays: row?.expiringSoonDays ?? 90,
      allowOfferStacking: row?.allowOfferStacking ?? false,
    };
  }

  // ------------------------------------------------------------------------------------ planning

  /** Prices a basket and picks batches (earliest expiry first unless the line names one). Writes nothing. */
  private async plan(
    tx: TenantTx,
    actor: PharmacyActor,
    input: SaleInput,
    today: string,
    customerId: string | null,
  ): Promise<Plan> {
    const settings = await this.settingsOf(tx, actor.tenantId);
    const ids = [...new Set(input.lines.map((l) => l.medicineId))];
    const medicines = await tx.medicine.findMany({
      where: { tenantId: actor.tenantId, id: { in: ids } },
      include: {
        branchSettings: { where: { branchId: actor.branchId }, select: { enabled: true } },
      },
    });
    const byId = new Map(medicines.map((m) => [m.id, m]));
    const batches = await tx.pharmacyStockBatch.findMany({
      where: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        medicineId: { in: ids },
        quantityOnHand: { gt: 0 },
      },
      orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const remaining = new Map(batches.map((b) => [b.id, b.quantityOnHand]));
    const allocations: Allocation[] = [];
    const canChangePrice = await this.can(actor, P.salesPriceChange);

    for (const [index, line] of input.lines.entries()) {
      const f = `lines.${index}`;
      const m = byId.get(line.medicineId);
      if (!m) return invalid(`${f}.medicineId`, 'MEDICINE_NOT_FOUND');
      if (!m.active || m.branchSettings.some((b) => !b.enabled)) {
        return conflictAt('MEDICINE_NOT_AVAILABLE', { field: `${f}.medicineId` });
      }
      if (m.gstRateBp === null) return conflictAt('GST_NOT_SET', { field: `${f}.medicineId` });
      const levelUnits = unitsOfLevel(line.unit, m.unitsPerPack, m.packsPerBox);
      if (levelUnits === null) return invalid(`${f}.unit`, 'UNIT_NOT_AVAILABLE');
      if (line.unit === 'LOOSE' && !m.canBeSoldLoose)
        return invalid(`${f}.unit`, 'LOOSE_NOT_ALLOWED');
      const stopMonths = m.expiryStopMonths ?? settings.defaultExpiryStopMonths;
      const mine = batches.filter((b) => b.medicineId === m.id);

      const take: Array<{ batch: (typeof batches)[number]; levelQty: number }> = [];
      // levels (strips, tablets ...) of this line that are not entered in stock, by batch
      const shortLevels = new Map<string, number>();
      const availableBefore = mine
        .filter((b) => isSellableBatch(isoDate(b.expiryDate)!, today, stopMonths))
        .reduce((n, b) => n + (remaining.get(b.id) ?? 0), 0);
      if (line.batchId) {
        const batch = mine.find((b) => b.id === line.batchId);
        if (!batch) return invalid(`${f}.batchId`, 'BATCH_NOT_FOUND');
        const expiry = isoDate(batch.expiryDate)!;
        if (expiry < today) return conflictAt('BATCH_EXPIRED', { field: `${f}.batchId` });
        if (!isSellableBatch(expiry, today, stopMonths)) {
          return conflictAt('BATCH_TOO_NEAR_EXPIRY', { field: `${f}.batchId`, expiryDate: expiry });
        }
        const left = remaining.get(batch.id) ?? 0;
        if (left < line.quantity * levelUnits) {
          return conflictAt('INSUFFICIENT_STOCK', { field: `${f}.quantity`, available: left });
        }
        take.push({ batch, levelQty: line.quantity });
      } else {
        let need = line.quantity;
        for (const batch of mine) {
          if (need === 0) break;
          if (!isSellableBatch(isoDate(batch.expiryDate)!, today, stopMonths)) continue;
          const whole = Math.floor((remaining.get(batch.id) ?? 0) / levelUnits);
          if (whole === 0) continue;
          const levelQty = Math.min(need, whole);
          take.push({ batch, levelQty });
          need -= levelQty;
          remaining.set(batch.id, (remaining.get(batch.id) ?? 0) - levelQty * levelUnits);
        }
        if (need > 0) {
          // Short of entered stock: the sale goes on, the shortfall leaves the nearest-expiry batch that is not
          // expired (it goes negative until the goods are received). Never for Schedule H1 or X; and a medicine with
          // no unexpired batch has nowhere to put it.
          const candidates = await tx.pharmacyStockBatch.findMany({
            where: {
              tenantId: actor.tenantId,
              branchId: actor.branchId,
              medicineId: m.id,
              expiryDate: { gte: new Date(`${today}T00:00:00.000Z`) },
            },
            orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          });
          const verdict = shortfallVerdict({
            schedule: m.schedule,
            today,
            isSellable: (expiry) => isSellableBatch(expiry, today, stopMonths),
            candidates: candidates.map((b) => ({
              id: b.id,
              expiryDate: isoDate(b.expiryDate)!,
              createdAt: b.createdAt,
              quantityOnHand: b.quantityOnHand,
            })),
          });
          if (!verdict.ok) {
            return conflictAt(
              verdict.reason === 'RESTRICTED_SCHEDULE'
                ? 'STOCK_SHORT_RESTRICTED'
                : 'NO_SELLABLE_BATCH',
              { field: `${f}.quantity`, available: availableBefore, short: need * levelUnits },
            );
          }
          const chosen = candidates.find((b) => b.id === verdict.batch.id)!;
          const already = take.find((t) => t.batch.id === chosen.id);
          if (already) already.levelQty += need;
          else take.push({ batch: chosen, levelQty: need });
          remaining.set(
            chosen.id,
            (remaining.get(chosen.id) ?? chosen.quantityOnHand) - need * levelUnits,
          );
          shortLevels.set(chosen.id, need);
          need = 0;
        }
      }
      if (line.batchId) {
        const t = take[0]!;
        remaining.set(t.batch.id, (remaining.get(t.batch.id) ?? 0) - t.levelQty * levelUnits);
      }

      for (const { batch, levelQty } of take) {
        const units = levelQty * levelUnits;
        const list = listAmount(batch.mrpPerPackPaise, batch.unitsPerPack, units);
        const original = listUnitPrice(batch.mrpPerPackPaise, batch.unitsPerPack, levelUnits);
        let amount = list;
        let changed = false;
        let entered: number | null = null;
        let reason: string | null = null;
        if (line.unitPricePaise !== undefined && line.unitPricePaise !== original) {
          if (!canChangePrice)
            return conflictAt('PRICE_CHANGE_NOT_ALLOWED', { field: `${f}.unitPricePaise` });
          if (!line.priceChangeReason) return invalid(`${f}.priceChangeReason`, 'REASON_REQUIRED');
          // a price above the printed MRP is not allowed by law; the counter only lowers a price
          if (line.unitPricePaise > original)
            return invalid(`${f}.unitPricePaise`, 'PRICE_ABOVE_MRP');
          changed = true;
          entered = line.unitPricePaise;
          reason = line.priceChangeReason;
          amount = entered * levelQty;
        }
        const g = splitGst(amount, 0, m.gstRateBp, settings.gstOnDiscountedPrice);
        const expiry = isoDate(batch.expiryDate)!;
        allocations.push({
          inputIndex: index,
          medicine: {
            id: m.id,
            name: m.name,
            manufacturer: m.manufacturer,
            hsnCode: m.hsnCode,
            schedule: m.schedule,
            form: m.form,
            gstRateBp: m.gstRateBp,
          },
          batch: {
            id: batch.id,
            batchNumber: batch.batchNumber,
            expiryDate: expiry,
            unitsPerPack: batch.unitsPerPack,
            packsPerBox: batch.packsPerBox,
            mrpPerPackPaise: batch.mrpPerPackPaise,
            quantityOnHand: batch.quantityOnHand,
          },
          unit: line.unit,
          levelUnits,
          quantityEntered: levelQty,
          quantityUnits: units,
          shortfallUnits: (shortLevels.get(batch.id) ?? 0) * levelUnits,
          listAmountPaise: list,
          priceChanged: changed,
          originalUnitPricePaise: changed ? original : null,
          enteredUnitPricePaise: entered,
          priceChangeReason: reason,
          amountPaise: amount,
          taxablePaise: g.taxable,
          gstPaise: g.gst,
          lineTotalPaise: g.total,
          discountPaise: 0,
          discountReason: null,
          offerId: null,
          prescriptionItemId: line.prescriptionItemId ?? null,
          nearExpiry: expiry <= isoPlusDays(today, settings.expiringSoonDays),
        });
      }
    }
    const offer = await applyDiscounts({
      tx,
      tenantId: actor.tenantId,
      input,
      lines: allocations,
      customerId,
      now: this.clock.now(),
      gstOnDiscountedPrice: settings.gstOnDiscountedPrice,
      allowStacking: settings.allowOfferStacking,
      canDiscount: await this.can(actor, P.salesDiscount),
      canOffer: await this.can(actor, P.offersApply),
    });
    const sum = (
      k: 'listAmountPaise' | 'taxablePaise' | 'gstPaise' | 'lineTotalPaise' | 'discountPaise',
    ) => allocations.reduce((n, a) => n + a[k], 0);
    const rounded = roundBill(sum('lineTotalPaise'), settings.roundingMode);
    return {
      allocations,
      settings,
      today,
      offer,
      totals: {
        mrpTotalPaise: sum('listAmountPaise'),
        discountPaise: sum('discountPaise'),
        taxablePaise: sum('taxablePaise'),
        gstPaise: sum('gstPaise'),
        roundOffPaise: rounded.roundOff,
        totalPaise: rounded.total,
      },
    };
  }

  private planView(plan: Plan) {
    return {
      today: plan.today,
      roundingMode: plan.settings.roundingMode,
      lines: plan.allocations.map((a, n) => ({
        lineNo: n + 1,
        inputIndex: a.inputIndex,
        medicineId: a.medicine.id,
        medicineName: a.medicine.name,
        manufacturer: a.medicine.manufacturer,
        hsnCode: a.medicine.hsnCode,
        schedule: a.medicine.schedule,
        unit: a.unit,
        quantity: a.quantityEntered,
        quantityUnits: a.quantityUnits,
        // units that go out as stock not yet entered (the batch will show below 0 until the goods are received)
        stockShortUnits: a.shortfallUnits,
        stockEnteredUnits: a.quantityUnits - a.shortfallUnits,
        batchId: a.batch.id,
        batchNumber: a.batch.batchNumber,
        expiryDate: a.batch.expiryDate,
        nearExpiry: a.nearExpiry,
        listUnitPricePaise: listUnitPrice(
          a.batch.mrpPerPackPaise,
          a.batch.unitsPerPack,
          a.levelUnits,
        ),
        priceChanged: a.priceChanged,
        enteredUnitPricePaise: a.enteredUnitPricePaise,
        amountPaise: a.amountPaise,
        discountPaise: a.discountPaise,
        offerId: a.offerId,
        gstRateBp: a.medicine.gstRateBp,
        ratePaise: a.taxablePaise,
        /** the price of ONE entered unit without GST: what the bill prints as Rate */
        unitRatePaise: divRound(a.taxablePaise, a.quantityEntered),
        gstPaise: a.gstPaise,
        lineTotalPaise: a.lineTotalPaise,
        needsRegister: a.medicine.schedule === 'H1' || a.medicine.schedule === 'NARCOTIC',
      })),
      totals: plan.totals,
      offer: plan.offer,
    };
  }

  async quote(actor: PharmacyActor, body: unknown) {
    const input = parsed(() => parseSale(body, true));
    return this.tenantDb.withTenant(async (tx) => {
      const today = hospitalToday(this.clock.now(), await hospitalZone(tx, actor.tenantId));
      return this.planView(await this.plan(tx, actor, input, today, input.customer?.id ?? null));
    });
  }

  /** Medicines for the counter's search box: name or code, with what can be sold now. */
  async searchMedicines(actor: PharmacyActor, q: string) {
    const term = q.trim().slice(0, SALE_LIMITS.searchMax);
    if (term.length < 2) return { items: [] };
    return this.counterRows(actor, {
      where: Prisma.sql`(m.name ILIKE ${likeOf(term)} OR m.code ILIKE ${likeOf(term)})`,
      order: Prisma.sql`(m.name ILIKE ${likeOf(term).slice(1)}) DESC, m.name, m.id`,
    });
  }

  /** The same rows for medicines named by id (a prescription brought to the counter): no name lookup. */
  async medicinesByIds(actor: PharmacyActor, ids: string[]) {
    return this.counterRows(actor, {
      where: Prisma.sql`m.id IN (${Prisma.join(ids)})`,
      order: Prisma.sql`m.name, m.id`,
    });
  }

  private async counterRows(actor: PharmacyActor, f: { where: Prisma.Sql; order: Prisma.Sql }) {
    return this.tenantDb.withTenant(async (tx) => {
      const today = hospitalToday(this.clock.now(), await hospitalZone(tx, actor.tenantId));
      const defaultStopMonths = (await this.settingsOf(tx, actor.tenantId)).defaultExpiryStopMonths;
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          code: string;
          name: string;
          manufacturer: string | null;
          schedule: string;
          unitsPerPack: number;
          packsPerBox: number | null;
          canBeSoldLoose: boolean;
          gstRateBp: number | null;
          sellableUnits: number;
          onHandUnits: number;
          /** expiry dates (YYYY-MM-DD) of the unexpired batches; the stop window is applied below */
          unexpiredExpiries: string[] | null;
          stopMonths: number | null;
          mrpPerPackPaise: number | null;
        }>
      >`SELECT m.id, m.code, m.name, m.manufacturer, m.schedule::text AS schedule,
               m.units_per_pack AS "unitsPerPack", m.packs_per_box AS "packsPerBox",
               m.can_be_sold_loose AS "canBeSoldLoose", m.gst_rate_bp AS "gstRateBp",
               coalesce(sum(b.quantity_on_hand) FILTER (WHERE b.expiry_date >= ${today}::date AND b.quantity_on_hand > 0), 0)::int AS "sellableUnits",
               coalesce(sum(b.quantity_on_hand) FILTER (WHERE b.quantity_on_hand > 0), 0)::int AS "onHandUnits",
               array_agg(b.expiry_date::text) FILTER (WHERE b.expiry_date >= ${today}::date) AS "unexpiredExpiries",
               m.expiry_stop_months AS "stopMonths",
               coalesce(
                 (array_agg(b.mrp_per_pack_paise ORDER BY b.expiry_date, b.created_at)
                    FILTER (WHERE b.quantity_on_hand > 0 AND b.expiry_date >= ${today}::date))[1],
                 (array_agg(b.mrp_per_pack_paise ORDER BY b.expiry_date, b.created_at)
                    FILTER (WHERE b.expiry_date >= ${today}::date))[1]) AS "mrpPerPackPaise"
          FROM medicines m
          LEFT JOIN pharmacy_stock_batches b
            ON b.tenant_id = m.tenant_id AND b.medicine_id = m.id AND b.branch_id = ${actor.branchId}
         WHERE m.tenant_id = ${actor.tenantId} AND m.active
           AND ${f.where}
           AND NOT EXISTS (SELECT 1 FROM pharmacy_branch_medicines pb
                            WHERE pb.tenant_id = m.tenant_id AND pb.branch_id = ${actor.branchId}
                              AND pb.medicine_id = m.id AND NOT pb.enabled)
         GROUP BY m.id
         ORDER BY ${f.order}
         LIMIT 20`;
      return {
        items: rows.map(({ onHandUnits, unexpiredExpiries, stopMonths, ...r }) => {
          // Short of entered stock the sale still goes on (the batch shows below 0 until the goods are received), but
          // never for Schedule H1 or X, and only when there is an unexpired batch to take the shortfall.
          // a normal sale's rule: there must be a batch outside the expiry stop window to take the shortfall
          const months = stopMonths ?? defaultStopMonths;
          const shortfallOk =
            !['H1', 'NARCOTIC'].includes(r.schedule) &&
            (unexpiredExpiries ?? []).some((e) => isSellableBatch(e, today, months));
          const canSell = r.gstRateBp !== null && (r.sellableUnits > 0 || shortfallOk);
          return {
            ...r,
            gstSet: r.gstRateBp !== null,
            shortfallOk,
            canSell,
            // why a medicine cannot be sold now (null when it can): the counter tells the person in words
            blockedReason:
              r.gstRateBp === null
                ? ('GST_NOT_SET' as const)
                : canSell
                  ? null
                  : onHandUnits > 0
                    ? ('EXPIRED' as const)
                    : ('OUT_OF_STOCK' as const),
          };
        }),
      };
    });
  }

  /** The batches the counter may pick for a line: stock on hand, not expired and outside the stop window. */
  async counterBatches(actor: PharmacyActor, medicineId: string) {
    return this.tenantDb.withTenant(async (tx) => {
      const m = await tx.medicine.findFirst({
        where: { tenantId: actor.tenantId, id: medicineId, active: true },
        select: { id: true, expiryStopMonths: true },
      });
      if (!m) return notFound();
      const settings = await this.settingsOf(tx, actor.tenantId);
      const today = hospitalToday(this.clock.now(), await hospitalZone(tx, actor.tenantId));
      const stopMonths = m.expiryStopMonths ?? settings.defaultExpiryStopMonths;
      const rows = await tx.pharmacyStockBatch.findMany({
        where: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          medicineId,
          quantityOnHand: { gt: 0 },
        },
        orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, batchNumber: true, expiryDate: true, quantityOnHand: true },
      });
      return {
        items: rows
          .filter((b) => isSellableBatch(isoDate(b.expiryDate)!, today, stopMonths))
          .map((b) => ({
            id: b.id,
            batchNumber: b.batchNumber,
            expiryDate: isoDate(b.expiryDate),
            units: b.quantityOnHand,
          })),
      };
    });
  }

  async paymentModes(actor: PharmacyActor) {
    return this.tenantDb.withTenant(async (tx) => ({
      items: await tx.paymentMode.findMany({
        where: { tenantId: actor.tenantId, active: true },
        select: { id: true, code: true, name: true, requiresReference: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
    }));
  }

  // ------------------------------------------------------------------------------------ the sale

  private hashOf(actor: PharmacyActor, input: SaleInput): string {
    const { idempotencyKey: _k, ...rest } = input;
    return createHash('sha256')
      .update(JSON.stringify({ branch: actor.branchId, ...rest }))
      .digest('hex');
  }

  async create(actor: PharmacyActor, body: unknown, headerKey: string | null) {
    const input = parsed(() => parseSale(body, false));
    const key = headerKey ?? input.idempotencyKey;
    if (!key) return invalid('idempotencyKey', 'KEY_REQUIRED');
    if (key.length < C.keyMin || key.length > C.keyMax || /\s/.test(key)) {
      return invalid('idempotencyKey', 'KEY_INVALID');
    }
    const hash = this.hashOf(actor, input);

    // who may do what: the right to sell, and one more for each special thing in this bill
    const hasRx = input.prescriptionId !== null;
    if (!(await this.can(actor, hasRx ? P.dispenseWrite : P.salesWrite))) {
      throw pharmacyError(403, PharmacyErrorCode.FORBIDDEN, {
        reason: hasRx ? 'DISPENSE_RIGHT_MISSING' : 'SALES_RIGHT_MISSING',
      });
    }

    const run = () =>
      this.tenantDb.withTenant((tx) => this.createIn(tx, actor, input, key, hash), {
        timeoutMs: 60_000,
      });
    try {
      return await asHttp(run);
    } catch (error) {
      // two requests with the same key at the same moment: the database let one in; the other reads it
      if ((error as { code?: string } | null)?.code === 'P2002') {
        const again = await this.tenantDb.withTenant(async (tx) => {
          const row = await tx.pharmacySale.findUnique({
            where: { tenantId_idempotencyKey: { tenantId: actor.tenantId, idempotencyKey: key } },
          });
          if (!row) throw error;
          if (row.requestHash !== hash || row.billedBy !== actor.userId)
            return conflictAt('IDEMPOTENCY_KEY_REUSED');
          return { ...(await this.viewOf(tx, actor.tenantId, row.id)), replay: true };
        });
        return again;
      }
      throw error;
    }
  }

  private async createIn(
    tx: TenantTx,
    actor: PharmacyActor,
    input: SaleInput,
    key: string,
    hash: string,
  ) {
    const existing = await tx.pharmacySale.findUnique({
      where: { tenantId_idempotencyKey: { tenantId: actor.tenantId, idempotencyKey: key } },
    });
    if (existing) {
      if (existing.requestHash !== hash || existing.billedBy !== actor.userId) {
        return conflictAt('IDEMPOTENCY_KEY_REUSED');
      }
      return { ...(await this.viewOf(tx, actor.tenantId, existing.id)), replay: true };
    }
    const zone = await hospitalZone(tx, actor.tenantId);
    const today = hospitalToday(this.clock.now(), zone);
    const ctx: StockCtx = {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      userId: actor.userId,
      today,
    };
    const profile = await this.numbering.requireProfile(tx, actor.tenantId, actor.branchId);
    const shiftId = await shiftForMoney(tx, actor);

    // prescription: the patient, the doctor and the date come from it
    let patientId: string | null = null;
    let doctorName = input.doctorName;
    let doctorRegNo: string | null = null;
    let rxDate: string | null = null;
    let patient: { id: string; name: string; phone: string | null } | null = null;
    if (input.prescriptionId) {
      const c = await tx.consultation.findFirst({
        where: {
          id: input.prescriptionId,
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          status: 'COMPLETED',
        },
        select: {
          completedAt: true,
          prescriptionItems: { select: { id: true } },
          doctor: {
            select: {
              printedName: true,
              registrationNo: true,
              user: { select: { displayName: true } },
            },
          },
          visit: {
            select: { visitDate: true, patient: { select: { id: true, name: true, phone: true } } },
          },
        },
      });
      if (!c) return notFound();
      patient = c.visit.patient;
      patientId = patient.id;
      doctorName = doctorName ?? c.doctor.printedName ?? c.doctor.user.displayName;
      doctorRegNo = c.doctor.registrationNo ?? null;
      rxDate = isoDate(c.visit.visitDate);
      const own = new Set(c.prescriptionItems.map((i) => i.id));
      for (const [i, l] of input.lines.entries()) {
        if (l.prescriptionItemId && !own.has(l.prescriptionItemId)) {
          return invalid(`lines.${i}.prescriptionItemId`, 'ITEM_NOT_ON_PRESCRIPTION');
        }
      }
    } else if (input.lines.some((l) => l.prescriptionItemId)) {
      return invalid('lines', 'ITEM_WITHOUT_PRESCRIPTION');
    }

    const customer = await this.resolveCustomer(tx, actor, input, patient);
    // One sale (or receipt) at a time per medicine and branch, held to the end of the transaction: the batches are read
    // AFTER the lock, so two sales at once can never both count the same stock or take the same shortfall. In id order,
    // so two baskets with the same medicines never wait on each other in a circle.
    for (const medicineId of [...new Set(input.lines.map((l) => l.medicineId))].sort()) {
      await lockMedicineBranch(tx, actor.tenantId, actor.branchId, medicineId);
    }
    const plan = await this.plan(tx, actor, input, today, customer?.id ?? null);
    const allocations = plan.allocations;

    // payments: modes, references, and the credit rule
    const modes = await tx.paymentMode.findMany({
      where: { tenantId: actor.tenantId, id: { in: input.payments.map((p) => p.paymentModeId) } },
    });
    for (const [i, p] of input.payments.entries()) {
      const mode = modes.find((m) => m.id === p.paymentModeId);
      if (!mode || !mode.active)
        return invalid(`payments.${i}.paymentModeId`, 'PAYMENT_MODE_INVALID');
      if (mode.requiresReference && !p.referenceNo)
        return invalid(`payments.${i}.referenceNo`, 'REFERENCE_REQUIRED');
    }
    const paid = input.payments.reduce((n, p) => n + p.amountPaise, 0);
    const total = plan.totals.totalPaise;
    if (paid > total) return invalid('payments', 'PAYMENT_EXCEEDS_TOTAL');
    const due = total - paid;
    if (due > 0) await this.checkCredit(tx, actor, customer, due);

    // Schedule H1 and X lines need their register details
    const register = this.registerRows(
      input,
      allocations,
      customer,
      patient,
      doctorName,
      doctorRegNo,
      rxDate,
    );

    const number = await this.numbering.next(tx, profile, 'BILL', financialYearOf(today));
    const t = plan.totals;
    const sale = await tx.pharmacySale.create({
      data: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        profileId: profile.id,
        saleNumber: number,
        financialYear: financialYearOf(today),
        saleKind: input.kind,
        departmentName: input.departmentName,
        customerId: customer?.id ?? null,
        customerName: customer?.name ?? input.customer?.name ?? null,
        customerPhone: customer?.phone ?? input.customer?.phone ?? null,
        patientId,
        prescriptionId: input.prescriptionId,
        doctorName,
        rxDate: rxDate ? new Date(`${rxDate}T00:00:00Z`) : null,
        mrpTotalPaise: t.mrpTotalPaise,
        discountPaise: t.discountPaise,
        taxablePaise: t.taxablePaise,
        gstPaise: t.gstPaise,
        roundOffPaise: t.roundOffPaise,
        totalPaise: t.totalPaise,
        billedBy: actor.userId,
        shiftId,
        idempotencyKey: key,
        requestHash: hash,
      },
    });

    const lineIds: string[] = [];
    for (const [n, a] of allocations.entries()) {
      const line = await tx.pharmacySaleLine.create({
        data: {
          tenantId: actor.tenantId,
          saleId: sale.id,
          lineNo: n + 1,
          medicineId: a.medicine.id,
          medicineName: a.medicine.name,
          manufacturer: a.medicine.manufacturer,
          hsnCode: a.medicine.hsnCode,
          schedule: a.medicine.schedule,
          batchId: a.batch.id,
          batchNumber: a.batch.batchNumber,
          expiryDate: new Date(`${a.batch.expiryDate}T00:00:00Z`),
          unitLevel: a.unit,
          quantityEntered: a.quantityEntered,
          quantityUnits: a.quantityUnits,
          unitsPerPack: a.batch.unitsPerPack,
          packsPerBox: a.batch.packsPerBox,
          mrpPerPackPaise: a.batch.mrpPerPackPaise,
          listAmountPaise: a.listAmountPaise,
          priceChanged: a.priceChanged,
          originalUnitPricePaise: a.originalUnitPricePaise,
          enteredUnitPricePaise: a.enteredUnitPricePaise,
          priceChangeReason: a.priceChangeReason,
          amountPaise: a.amountPaise,
          discountPaise: a.discountPaise,
          discountReason: a.discountReason,
          offerId: a.offerId,
          gstRateBp: a.medicine.gstRateBp,
          taxablePaise: a.taxablePaise,
          gstPaise: a.gstPaise,
          lineTotalPaise: a.lineTotalPaise,
          prescriptionItemId: a.prescriptionItemId,
        },
      });
      lineIds.push(line.id);
      await this.engine.sellFromBatch(tx, ctx, {
        batchId: a.batch.id,
        quantityUnits: a.quantityUnits,
        minExpiry: minSellableExpiry(
          today,
          await this.stopMonthsOf(tx, actor.tenantId, a.medicine.id, plan.settings),
        ),
        reference: {
          type: 'PHARMACY_SALE',
          id: sale.id,
        },
        idempotencyKey: `sale-${sale.id}-${n + 1}`,
        // a shortfall leaves the batch below 0 on purpose (Schedule H1 and X never get here: the plan refused them)
        allowShortfall: a.shortfallUnits > 0,
      });
    }
    if (plan.offer) {
      await tx.pharmacyOfferRedemption.create({
        data: {
          tenantId: actor.tenantId,
          offerId: plan.offer.id,
          saleId: sale.id,
          customerId: customer?.id ?? null,
          discountPaise: plan.offer.discountPaise,
        },
      });
    }
    for (const r of register) {
      await tx.pharmacyScheduleRegisterEntry.create({
        data: {
          tenantId: actor.tenantId,
          saleId: sale.id,
          saleLineId: lineIds[r.allocationIndex]!,
          branchId: actor.branchId,
          medicineId: allocations[r.allocationIndex]!.medicine.id,
          schedule: allocations[r.allocationIndex]!.medicine.schedule,
          quantityUnits: allocations[r.allocationIndex]!.quantityUnits,
          patientName: r.patientName,
          patientAge: r.patientAge,
          patientAddress: r.patientAddress,
          patientPhone: r.patientPhone,
          prescriberName: r.prescriberName,
          prescriberRegNo: r.prescriberRegNo,
          rxDate: new Date(`${r.rxDate}T00:00:00Z`),
        },
      });
    }
    for (const p of input.payments) {
      await tx.pharmacySalePayment.create({
        data: {
          tenantId: actor.tenantId,
          saleId: sale.id,
          branchId: actor.branchId,
          paymentModeId: p.paymentModeId,
          amountPaise: p.amountPaise,
          referenceNo: p.referenceNo,
          receivedBy: actor.userId,
          shiftId,
        },
      });
    }
    // the prescription lines this bill covered are now given
    for (const itemId of new Set(
      allocations.map((a) => a.prescriptionItemId).filter((x): x is string => !!x),
    )) {
      await tx.pharmacyRxLineState.upsert({
        where: {
          tenantId_prescriptionItemId: { tenantId: actor.tenantId, prescriptionItemId: itemId },
        },
        create: {
          tenantId: actor.tenantId,
          branchId: actor.branchId,
          prescriptionItemId: itemId,
          state: 'GIVEN',
          markedBy: actor.userId,
        },
        update: { state: 'GIVEN', markedBy: actor.userId, markedAt: new Date() },
      });
    }
    await tx.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        branchId: actor.branchId,
        action: SALE_AUDIT.sale.action,
        entityType: SALE_AUDIT.sale.entityType,
        entityId: sale.id,
        reason: 'Pharmacy sale made',
        metadata: {
          kind: input.kind,
          lines: allocations.length,
          priceChanged: allocations.filter((a) => a.priceChanged).length,
          discounted: allocations.filter((a) => a.discountPaise > 0).length,
          offer: plan.offer !== null,
          onCredit: due > 0,
          register: register.length,
          prescription: hasRxFlag(input),
        },
      },
    });
    return { ...(await this.viewOf(tx, actor.tenantId, sale.id)), replay: false };
  }

  private async stopMonthsOf(
    tx: TenantTx,
    tenantId: string,
    medicineId: string,
    settings: Settings,
  ) {
    const m = await tx.medicine.findFirst({
      where: { tenantId, id: medicineId },
      select: { expiryStopMonths: true },
    });
    return m?.expiryStopMonths ?? settings.defaultExpiryStopMonths;
  }

  private async resolveCustomer(
    tx: TenantTx,
    actor: PharmacyActor,
    input: SaleInput,
    patient: { id: string; name: string; phone: string | null } | null,
  ) {
    if (input.customer?.id) {
      const c = await tx.pharmacyCustomer.findFirst({
        where: { tenantId: actor.tenantId, id: input.customer.id, active: true },
      });
      if (!c) return invalid('customer.id', 'CUSTOMER_NOT_FOUND');
      return c;
    }
    if (patient) {
      const found = await tx.pharmacyCustomer.findFirst({
        where: { tenantId: actor.tenantId, patientId: patient.id },
      });
      if (found) {
        if (!found.active) return invalid('customer', 'CUSTOMER_INACTIVE');
        return found;
      }
      return tx.pharmacyCustomer.create({
        data: {
          tenantId: actor.tenantId,
          name: patient.name,
          phone: patient.phone && /^[0-9+() -]{5,20}$/.test(patient.phone) ? patient.phone : null,
          customerType: 'OPD_PATIENT',
          patientId: patient.id,
          createdBy: actor.userId,
        },
      });
    }
    const name = input.customer?.name;
    const phone = input.customer?.phone;
    if (!name && !phone) return null;
    if (phone) {
      const found = await tx.pharmacyCustomer.findFirst({
        where: { tenantId: actor.tenantId, phone, customerType: 'WALK_IN' },
      });
      if (found) return found;
    }
    return tx.pharmacyCustomer.create({
      data: {
        tenantId: actor.tenantId,
        name: name ?? phone!,
        phone: phone ?? null,
        customerType: 'WALK_IN',
        createdBy: actor.userId,
      },
    });
  }

  /** What is owed may go on credit only for a customer an admin marked, with the right, inside the limit. */
  private async checkCredit(
    tx: TenantTx,
    actor: PharmacyActor,
    customer: {
      id: string;
      creditAllowed: boolean;
      creditLimitPaise: number | null;
      staffUserId: string | null;
    } | null,
    due: number,
  ) {
    if (!customer || !customer.creditAllowed) return conflictAt('CREDIT_NOT_ALLOWED');
    if (!(await this.can(actor, P.creditSell))) {
      throw pharmacyError(403, PharmacyErrorCode.FORBIDDEN, { reason: 'CREDIT_RIGHT_MISSING' });
    }
    if (customer.staffUserId) {
      const u = await tx.user.findFirst({
        where: { tenantId: actor.tenantId, id: customer.staffUserId },
        select: { isActive: true },
      });
      if (!u?.isActive) return conflictAt('CREDIT_NOT_ALLOWED');
    }
    const settings = await tx.pharmacySettings.findUnique({
      where: { tenantId: actor.tenantId },
      select: { creditLimitDefaultPaise: true },
    });
    const limit = customer.creditLimitPaise ?? settings?.creditLimitDefaultPaise ?? null;
    if (limit !== null) {
      const outstanding = await this.outstandingOf(tx, actor.tenantId, customer.id);
      if (outstanding + due > limit) {
        return conflictAt('CREDIT_LIMIT_EXCEEDED', {
          limitPaise: limit,
          outstandingPaise: outstanding,
        });
      }
    }
  }

  /** What a customer still owes across all bills: charge less reversals, less paid and not refunded. */
  async outstandingOf(tx: TenantTx, tenantId: string, customerId: string): Promise<number> {
    const rows = await tx.$queryRaw<Array<{ due: bigint | null }>>`SELECT
        sum((total_paise - reversed_paise) - (paid_paise - refunded_paise)) AS due
      FROM pharmacy_sales WHERE tenant_id = ${tenantId} AND customer_id = ${customerId}`;
    return Number(rows[0]?.due ?? 0);
  }

  private registerRows(
    input: SaleInput,
    allocations: Allocation[],
    customer: { name: string; phone: string | null } | null,
    patient: { name: string; phone: string | null } | null,
    doctorName: string | null,
    doctorRegNo: string | null,
    rxDate: string | null,
  ) {
    const rows: Array<{
      allocationIndex: number;
      patientName: string;
      patientAge: number | null;
      patientAddress: string;
      patientPhone: string | null;
      prescriberName: string;
      prescriberRegNo: string;
      rxDate: string;
    }> = [];
    for (const [i, a] of allocations.entries()) {
      if (a.medicine.schedule !== 'H1' && a.medicine.schedule !== 'NARCOTIC') continue;
      const given = input.register.find((r) => r.lineIndex === a.inputIndex);
      const f = `register.${a.inputIndex}`;
      const need = (value: string | null | undefined, field: string): string => {
        const v = value?.trim();
        if (!v) return invalid(`${f}.${field}`, 'REGISTER_REQUIRED');
        return v;
      };
      rows.push({
        allocationIndex: i,
        patientName: need(given?.patientName ?? patient?.name ?? customer?.name, 'patientName'),
        patientAge: given?.patientAge ?? null,
        patientAddress: need(given?.patientAddress, 'patientAddress'),
        patientPhone: given?.patientPhone ?? patient?.phone ?? customer?.phone ?? null,
        prescriberName: need(given?.prescriberName ?? doctorName, 'prescriberName'),
        prescriberRegNo: need(given?.prescriberRegNo ?? doctorRegNo, 'prescriberRegNo'),
        rxDate: need(given?.rxDate ?? rxDate, 'rxDate'),
      });
    }
    return rows;
  }

  // ------------------------------------------------------------------------------------ reading

  private async viewOf(tx: TenantTx, tenantId: string, id: string) {
    const s = await tx.pharmacySale.findFirstOrThrow({ where: { id, tenantId } });
    const lines = await tx.pharmacySaleLine.findMany({
      where: { tenantId, saleId: id },
      orderBy: { lineNo: 'asc' },
    });
    const payments = await tx.pharmacySalePayment.findMany({
      where: { tenantId, saleId: id },
      orderBy: { paidAt: 'asc' },
    });
    const returned = await tx.pharmacyReturnLine.groupBy({
      by: ['saleLineId'],
      where: { tenantId, saleLineId: { in: lines.map((l) => l.id) } },
      _sum: { quantityUnits: true },
    });
    const modes = await tx.paymentMode.findMany({
      where: { tenantId, id: { in: payments.map((p) => p.paymentModeId) } },
      select: { id: true, code: true, name: true },
    });
    const user = await tx.user.findFirst({
      where: { tenantId, id: s.billedBy },
      select: { displayName: true },
    });
    return {
      id: s.id,
      branchId: s.branchId,
      profileId: s.profileId,
      saleNumber: s.saleNumber,
      saleKind: s.saleKind,
      departmentName: s.departmentName,
      createdAt: s.createdAt.toISOString(),
      billedBy: s.billedBy,
      billedByName: user?.displayName ?? null,
      customerId: s.customerId,
      customerName: s.customerName,
      customerPhone: s.customerPhone,
      patientId: s.patientId,
      prescriptionId: s.prescriptionId,
      doctorName: s.doctorName,
      mrpTotalPaise: s.mrpTotalPaise,
      discountPaise: s.discountPaise,
      taxablePaise: s.taxablePaise,
      gstPaise: s.gstPaise,
      roundOffPaise: s.roundOffPaise,
      totalPaise: s.totalPaise,
      paidPaise: s.paidPaise,
      refundedPaise: s.refundedPaise,
      reversedPaise: s.reversedPaise,
      duePaise: s.totalPaise - s.reversedPaise - (s.paidPaise - s.refundedPaise),
      paymentStatus: s.paymentStatus,
      lines: lines.map((l) => ({
        lineNo: l.lineNo,
        medicineId: l.medicineId,
        medicineName: l.medicineName,
        manufacturer: l.manufacturer,
        hsnCode: l.hsnCode,
        schedule: l.schedule,
        batchId: l.batchId,
        batchNumber: l.batchNumber,
        expiryDate: isoDate(l.expiryDate),
        unit: l.unitLevel,
        quantity: l.quantityEntered,
        quantityUnits: l.quantityUnits,
        returnedUnits: returned.find((r) => r.saleLineId === l.id)?._sum.quantityUnits ?? 0,
        priceChanged: l.priceChanged,
        originalUnitPricePaise: l.originalUnitPricePaise,
        enteredUnitPricePaise: l.enteredUnitPricePaise,
        priceChangeReason: l.priceChangeReason,
        amountPaise: l.amountPaise,
        discountPaise: l.discountPaise,
        discountReason: l.discountReason,
        offerId: l.offerId,
        gstRateBp: l.gstRateBp,
        ratePaise: l.taxablePaise,
        unitRatePaise: divRound(l.taxablePaise, l.quantityEntered),
        gstPaise: l.gstPaise,
        lineTotalPaise: l.lineTotalPaise,
      })),
      payments: payments.map((p) => ({
        id: p.id,
        paymentModeId: p.paymentModeId,
        modeName: modes.find((m) => m.id === p.paymentModeId)?.name ?? null,
        amountPaise: p.amountPaise,
        referenceNo: p.referenceNo,
        paidAt: p.paidAt.toISOString(),
      })),
    };
  }

  /** One bill. A person without pharmacy.sales.read sees only the bills they made themselves. */
  async get(actor: PharmacyActor, id: string) {
    const canRead = await this.can(actor, P.salesRead);
    return this.tenantDb.withTenant(async (tx) => {
      const s = await tx.pharmacySale.findFirst({
        where: { id, tenantId: actor.tenantId, branchId: actor.branchId },
        select: { billedBy: true },
      });
      if (!s || (!canRead && s.billedBy !== actor.userId)) return notFound();
      return this.viewOf(tx, actor.tenantId, id);
    });
  }

  async list(
    actor: PharmacyActor,
    q: {
      from?: string;
      to?: string;
      q?: string;
      status?: string;
      customerId?: string;
      kind?: string;
      page: number;
      /** only the bills made by this person (the list of a pharmacist) */
      billedBy?: string;
    },
  ) {
    return this.tenantDb.withTenant(async (tx) => {
      const zone = await hospitalZone(tx, actor.tenantId);
      const day = (d: string | undefined) =>
        d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? Prisma.sql`${d}::date` : null;
      const from = day(q.from);
      const to = day(q.to);
      const conds = [
        Prisma.sql`s.tenant_id = ${actor.tenantId}`,
        Prisma.sql`s.branch_id = ${actor.branchId}`,
        q.billedBy ? Prisma.sql`s.billed_by = ${q.billedBy}` : Prisma.empty,
        from ? Prisma.sql`(s.created_at AT TIME ZONE ${zone})::date >= ${from}` : Prisma.empty,
        to ? Prisma.sql`(s.created_at AT TIME ZONE ${zone})::date <= ${to}` : Prisma.empty,
        q.q ? Prisma.sql`s.sale_number ILIKE ${likeOf(q.q.slice(0, 60))}` : Prisma.empty,
        q.status && ['UNPAID', 'PART_PAID', 'PAID'].includes(q.status)
          ? Prisma.sql`s.payment_status = ${q.status}`
          : Prisma.empty,
        q.customerId && C.idPattern.test(q.customerId)
          ? Prisma.sql`s.customer_id = ${q.customerId}`
          : Prisma.empty,
        q.kind === 'SALE' || q.kind === 'DEPARTMENT_SUPPLY'
          ? Prisma.sql`s.sale_kind = ${q.kind}`
          : Prisma.empty,
      ].filter((c) => c !== Prisma.empty);
      const where = Prisma.join(conds, ' AND ');
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          saleNumber: string;
          createdAt: Date;
          customerName: string | null;
          saleKind: string;
          totalPaise: number;
          paidPaise: number;
          paymentStatus: string;
          lineCount: number;
          total: number;
        }>
      >`SELECT s.id, s.sale_number AS "saleNumber", s.created_at AS "createdAt", s.customer_name AS "customerName",
               s.sale_kind AS "saleKind", s.total_paise AS "totalPaise", s.paid_paise AS "paidPaise",
               s.payment_status AS "paymentStatus",
               (SELECT count(*) FROM pharmacy_sale_lines l WHERE l.tenant_id = s.tenant_id AND l.sale_id = s.id)::int AS "lineCount",
               (count(*) OVER ())::int AS total
          FROM pharmacy_sales s WHERE ${where}
         ORDER BY s.created_at DESC, s.id DESC
         LIMIT ${PAGE} OFFSET ${(q.page - 1) * PAGE}`;
      return {
        page: q.page,
        pageSize: PAGE,
        total: rows[0]?.total ?? 0,
        items: rows.map(({ total: _t, createdAt, ...r }) => ({
          ...r,
          createdAt: createdAt.toISOString(),
        })),
      };
    });
  }

  /** The purchases of one customer, newest first (customers.read). */
  async purchasesOf(actor: PharmacyActor, customerId: string, page: number) {
    return this.tenantDb.withTenant(async (tx) => {
      const customer = await tx.pharmacyCustomer.findFirst({
        where: { tenantId: actor.tenantId, id: customerId },
        select: { id: true, name: true, phone: true, customerType: true },
      });
      if (!customer) return notFound();
      const rows = await tx.pharmacySale.findMany({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, customerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * PAGE,
        take: PAGE,
        include: {
          lines: {
            orderBy: { lineNo: 'asc' },
            select: { medicineName: true, quantityEntered: true, unitLevel: true },
          },
        },
      });
      const total = await tx.pharmacySale.count({
        where: { tenantId: actor.tenantId, branchId: actor.branchId, customerId },
      });
      return {
        customer,
        page,
        pageSize: PAGE,
        total,
        items: rows.map((s) => ({
          id: s.id,
          saleNumber: s.saleNumber,
          createdAt: s.createdAt.toISOString(),
          totalPaise: s.totalPaise,
          paymentStatus: s.paymentStatus,
          lines: s.lines.map((l) => ({
            medicineName: l.medicineName,
            quantity: l.quantityEntered,
            unit: l.unitLevel,
          })),
        })),
      };
    });
  }
}

function isoPlusDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const hasRxFlag = (input: SaleInput) => input.prescriptionId !== null;
