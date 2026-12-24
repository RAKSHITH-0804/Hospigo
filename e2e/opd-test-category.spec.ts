import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import { urlTargetsTestDb } from '../scripts/db/test-db-name.mjs';
import { closeSessions, copy, sharedSession } from './helpers';
import { investigationNameFor, runTail } from './realistic';

/**
 * Settings, OPD, Tests (Phase 3): the category of a test. The spec makes two scan-like lab tests in the
 * test database (the demo tests are called "Mock Test ..."), changes one by hand with Edit, moves the
 * other through the list of likely scans, and removes both again. Nothing changes without a click.
 */
test.describe.configure({ mode: 'serial' });
test.afterAll(closeSessions);

const t = copy.masters.tests;
const stamp = Date.now();
// The realistic names come from a short list, and the demo catalogue holds some of the same names ("X-Ray Chest PA View"):
// a name that is the same as a catalogue test would show two rows. A run tail after the name makes it this run's own.
const tail = runTail();
const xrayName = `${investigationNameFor(String(stamp), 'xray')} ${tail}`;
const usgName = `${investigationNameFor(String(stamp), 'usg')} ${tail}`;
const codes = [`XRY${tail}`, `USG${tail}`];

async function owner<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const url = process.env.DATABASE_URL_OWNER_TEST;
  if (!url || !urlTargetsTestDb(url)) {
    throw new Error('DATABASE_URL_OWNER_TEST must point at the test database');
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

test.beforeAll(async () => {
  await owner(async (c) => {
    const hospital = await c.query<{ id: string }>(
      "SELECT id FROM hospitals WHERE code = 'LAKESHORE' LIMIT 1",
    );
    const tenant = hospital.rows[0]?.id;
    if (!tenant) throw new Error('the demo hospital LAKESHORE is not in the test database');
    for (const [code, name] of [
      [codes[0], xrayName],
      [codes[1], usgName],
    ] as const) {
      await c.query(
        `INSERT INTO charge_items (id, tenant_id, code, name, kind, taxable, tax_rate_bp, active, updated_at)
         VALUES (gen_random_uuid()::text, $1, $2, $3, 'INVESTIGATION', false, 0, true, now())`,
        [tenant, code, name],
      );
    }
  });
});

test.afterAll(async () => {
  await owner((c) => c.query('DELETE FROM charge_items WHERE code = ANY($1::text[])', [codes]));
});

test('the Tests page lists tests as Lab; Edit moves one to Radiology with a kind of scan', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'superadmin');
  await page.goto('/app/settings/tests');
  await expect(page.getByRole('heading', { name: t.title }).first()).toBeVisible();

  const search = page.getByRole('searchbox', { name: t.searchLabel });
  await search.fill(xrayName);
  const row = page.getByRole('row', { name: new RegExp(xrayName) });
  await expect(row).toBeVisible();
  await expect(row.getByText(t.categories.LAB!)).toBeVisible();

  // the Radiology filter does not list it yet; the Lab filter does
  const filters = page.getByRole('group', { name: t.filterLabel });
  await filters.getByRole('button', { name: t.filters.RADIOLOGY! }).click();
  await expect(page.getByRole('row', { name: new RegExp(xrayName) })).toHaveCount(0);
  await filters.getByRole('button', { name: t.filters.LAB! }).click();
  await expect(page.getByRole('row', { name: new RegExp(xrayName) })).toBeVisible();

  // Edit: Radiology needs a kind of scan (the API refuses without it), then it is saved
  await page.getByRole('button', { name: `${xrayName}: ${t.edit}` }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(t.categoryLabel).selectOption('RADIOLOGY');
  await dialog.getByRole('button', { name: t.save }).click();
  await expect(dialog.getByText(staffRefusal('MODALITY_REQUIRED'))).toBeVisible();
  await dialog.getByLabel(t.modalityLabel).selectOption('XRAY');
  await dialog.getByRole('button', { name: t.save }).click();
  await expect(page.getByText(t.saved)).toBeVisible();

  await filters.getByRole('button', { name: t.filters.RADIOLOGY! }).click();
  const moved = page.getByRole('row', { name: new RegExp(xrayName) });
  await expect(moved).toBeVisible();
  await expect(moved.getByText(t.modalities.XRAY!)).toBeVisible();
});

test('likely scans: only suggests, and moves only the ticked test after the question', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'superadmin');
  await page.goto('/app/settings/tests');
  await page.getByRole('button', { name: t.suggestionsFind }).click();
  const panel = page.getByRole('region', { name: t.suggestionsTitle });
  // the X-ray test was moved by hand, so only the USG one is suggested; looking changes nothing
  await expect(panel.getByText(usgName)).toBeVisible();
  await expect(panel.getByText(xrayName)).toHaveCount(0);
  await expect(panel.getByRole('button', { name: t.suggestionsMove })).toBeDisabled();

  await panel.getByLabel(new RegExp(usgName)).check();
  await panel.getByRole('button', { name: t.suggestionsMove }).click();
  // asking is not doing: Cancel leaves it as a lab test
  await page.getByRole('dialog').getByRole('button', { name: t.cancel }).click();
  const stillLab = await owner((c) =>
    c.query<{ category: string }>('SELECT category FROM charge_items WHERE code = $1', [codes[1]]),
  );
  expect(stillLab.rows[0]?.category).toBe('LAB');

  await panel.getByRole('button', { name: t.suggestionsMove }).click();
  await page.getByRole('dialog').getByRole('button', { name: t.confirmMove }).click();
  await expect(page.getByText(t.moved.replace('{n}', '1'))).toBeVisible();
  await expect(panel.getByText(usgName)).toHaveCount(0);
  const nowRadiology = await owner((c) =>
    c.query<{ category: string; modality: string }>(
      'SELECT category, modality FROM charge_items WHERE code = $1',
      [codes[1]],
    ),
  );
  expect(nowRadiology.rows[0]).toEqual({ category: 'RADIOLOGY', modality: 'USG' });
});

/** The sentence the screen shows for a refusal code of the API. */
function staffRefusal(reason: string): string {
  return copy.masters.errors.reasons[reason] ?? reason;
}
