import { expect, type Page } from '@playwright/test';
import { makerFor, runTail, supplierNameFor } from './realistic';

/**
 * Setup of the Pharmacy billing browser tests: a business profile, a supplier, medicines with stock. Done with direct
 * calls through the web's own route handlers (the signed-in page's cookies), so the tests do not click through the
 * stock screens just to get something to sell. Every code carries the run's suffix, so runs never collide.
 */
export type SetupMedicine = { id: string; code: string; name: string };

const suffix = runTail();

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
