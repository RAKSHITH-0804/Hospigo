import { expect, type Page } from '@playwright/test';
import { makerFor, runTail, supplierNameFor } from './realistic';

/**
 * Setup of the Pharmacy billing browser tests: a business profile, a supplier, medicines with stock. Done with direct
 * calls through the web's own route handlers (the signed-in page's cookies), so the tests do not click through the
 * stock screens just to get something to sell. Every code carries the run's suffix, so runs never collide.
 */
export type SetupMedicine = { id: string; code: string; name: string };

export async function post<T>(
  page: Page,
  url: string,
  body: unknown,
  method: 'POST' | 'PUT' | 'PATCH' = 'POST',
) {
  // a write needs the browser origin and the signed-in branch (the web refuses it otherwise)
  const active = (await (await page.request.get('/api/auth/active-branch')).json()) as {
    activeBranchId: string;
  };
  const res = await page.request.fetch(url, {
    method,
    data: body,
    headers: {
      'content-type': 'application/json',
      origin: new URL(page.url()).origin,
      'x-hospigo-branch': active.activeBranchId,
    },
  });
  const text = await res.text();
  expect(res.ok(), `${method} ${url} -> ${res.status()} ${text}`).toBeTruthy();
  return (text ? JSON.parse(text) : {}) as T;
}

export async function ensureProfile(admin: Page): Promise<void> {
  await post(
    admin,
    '/api/staff/pharmacy/billing/profile',
    {
      branchId: null,
      legalName: 'Lakeview Pharmacy Traders',
      addressLine1: '12 Market Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560001',
      gstin: null,
      billNumberFormat: 'PB/{FY}/{SEQ:5}',
      creditNoteNumberFormat: 'CN/{FY}/{SEQ:5}',
      receiptNumberFormat: 'PR/{FY}/{SEQ:5}',
    },
    'PUT',
  );
}

export type StockedMedicine = SetupMedicine & { mrpPerPackPaise: number };

/**
 * Makes one supplier and the named medicines, each with `packs` packs of 10 tablets in one batch.
 * GST 5 percent unless `gstRateBp` says otherwise (null leaves it unset).
 */
export async function stockMedicines(
  admin: Page,
  wanted: Array<{
    /** the key in the answer, and the readable name before the maker */
    label: string;
    /** three letters of the code and of the batch number, like PCM */
    abbr: string;
    schedule?: 'NONE' | 'H' | 'H1' | 'NARCOTIC';
    gstRateBp?: number | null;
    packs?: number;
    mrpPerPackPaise?: number;
  }>,
): Promise<Record<string, StockedMedicine>> {
  const suffix = runTail();
  const supplier = await post<{ id: string }>(admin, '/api/staff/pharmacy/suppliers', {
    code: `SUP${suffix}`,
    name: supplierNameFor(suffix),
  });
  const out: Record<string, StockedMedicine> = {};
  const lines: unknown[] = [];
  for (const w of wanted) {
    const code = `${w.abbr}${suffix}`;
    const name = `${w.label}, ${makerFor(code)}`;
    const mrp = w.mrpPerPackPaise ?? 10_000;
    const med = await post<{ id: string }>(admin, '/api/staff/pharmacy/medicines', {
      code,
      name,
      unit: 'TABLET',
      unitsPerPack: 10,
      packUnit: 'STRIP',
      packsPerBox: 10,
      canBeSoldLoose: true,
      schedule: w.schedule ?? 'NONE',
      gstRateBp: w.gstRateBp === undefined ? 500 : w.gstRateBp,
      reorderLevel: 0,
      active: true,
    });
    out[w.label] = { id: med.id, code, name, mrpPerPackPaise: mrp };
    if ((w.packs ?? 20) > 0) {
      lines.push({
        medicineId: med.id,
        batchNumber: `${w.abbr}${suffix.slice(0, 4)}A`,
        expiry: '12/2031',
        enteredUnit: 'PACK',
        enteredQuantity: w.packs ?? 20,
        freeQuantity: 0,
        enteredPricePaise: Math.round(mrp / 2),
        mrpPerPackPaise: mrp,
      });
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  await post(admin, '/api/staff/pharmacy/stock/receipts', {
    supplierId: supplier.id,
    supplierInvoiceNo: `INV/${suffix}`,
    receivedDate: today,
    idempotencyKey: `e2e-billing-${suffix}`,
    lines,
  });
  return out;
}

export type MadeSale = { id: string; saleNumber: string; totalPaise: number };

/**
 * Makes a bill through the web's route handler (the signed-in page's cookies), paid in full in cash unless `paid` says
 * otherwise. Used by the tests that need a bill to look at, print, return or settle.
 */
export async function sellViaApi(
  page: Page,
  sale: {
    medicineId: string;
    unit?: 'LOOSE' | 'STRIP' | 'BOX';
    quantity?: number;
    /** paise paid in cash; default: the whole bill (found by asking for a quote first) */
    paidPaise?: number;
    customer?: { id?: string; name?: string };
    extra?: Record<string, unknown>;
  },
): Promise<MadeSale> {
  const lines = [
    { medicineId: sale.medicineId, unit: sale.unit ?? 'STRIP', quantity: sale.quantity ?? 1 },
  ];
  const base = {
    lines,
    ...(sale.customer ? { customer: sale.customer } : {}),
    ...(sale.extra ?? {}),
  };
  const quote = await post<{ totals: { totalPaise: number } }>(
    page,
    '/api/staff/pharmacy/billing/sales/quote',
    base,
  );
  const modes = await (
    await page.request.get('/api/staff/pharmacy/billing/counter/payment-modes')
  ).json();
  const cash = (modes.items as Array<{ id: string; code: string }>).find((m) => m.code === 'CASH')!;
  const paid = sale.paidPaise ?? quote.totals.totalPaise;
  const made = await post<MadeSale>(page, '/api/staff/pharmacy/billing/sales', {
    ...base,
    payments: paid > 0 ? [{ paymentModeId: cash.id, amountPaise: paid, referenceNo: null }] : [],
    idempotencyKey: `e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  });
  return made;
}

/** Makes the counters (a name that exists already is left as it is). */
export async function ensureCounters(admin: Page, names: string[]): Promise<void> {
  const active = (await (await admin.request.get('/api/auth/active-branch')).json()) as {
    activeBranchId: string;
  };
  for (const name of names) {
    await admin.request.fetch('/api/staff/pharmacy/billing/counters', {
      method: 'POST',
      data: { name },
      headers: {
        'content-type': 'application/json',
        origin: new URL(admin.url()).origin,
        'x-hospigo-branch': active.activeBranchId,
      },
    });
  }
}

/** Closes the open shift of the signed-in person, if there is one, counting exactly what the system expects. */
export async function closeOpenShift(page: Page): Promise<void> {
  const current = await (
    await page.request.get('/api/staff/pharmacy/billing/shifts/current')
  ).json();
  if (!current.id) return;
  const active = (await (await page.request.get('/api/auth/active-branch')).json()) as {
    activeBranchId: string;
  };
  const counts = (
    (current.expectedNow ?? []) as Array<{ paymentModeId: string; expectedPaise: number }>
  ).map((e) => ({ paymentModeId: e.paymentModeId, countedPaise: e.expectedPaise }));
  await page.request.fetch(`/api/staff/pharmacy/billing/shifts/${current.id}/close`, {
    method: 'POST',
    data: { counts },
    headers: {
      'content-type': 'application/json',
      origin: new URL(page.url()).origin,
      'x-hospigo-branch': active.activeBranchId,
    },
  });
}
