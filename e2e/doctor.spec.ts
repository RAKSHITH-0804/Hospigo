import { expect, test, type Page } from '@playwright/test';
import { closeSessions, copy, sharedSession, waitForPaidVisit } from './helpers';

/**
 * Doctor (UI refactor run 2, stage f): the consult page with the save bar that never covers a field
 * (1280x720 and 390), "Complete consultation" asks first, a completed visit is locked, the doctor's own
 * queue, and the read-only patient view.
 */
test.describe.configure({ mode: 'serial' });
test.afterAll(closeSessions);

const c = copy.opd.clinical.consult;
let visitId = '';
let patientUrl = '';
const stamp = Date.now();

test('prepare: a paid visit that the doctor has started', async ({ browser }) => {
  const page = await sharedSession(browser, 'reception');
  const doctor = await sharedSession(browser, 'doctor');
  await page.goto('/app/patients/new');
  await page.getByLabel('Full name *').fill(`Doctor Probe ${stamp}`);
  await page.getByTestId('patient-age').fill('52');
  await page.getByLabel('Phone *').fill(`9${String(stamp).slice(-9)}`);
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page.waitForURL(/\/app\/patients\/(?!new)[a-z0-9]+$/);
  patientUrl = page.url().replace(/^https?:\/\/[^/]+/, '');
  await page.getByRole('link', { name: 'New visit' }).click();
  await page.getByRole('radio', { name: /Sunita Deshpande/ }).check();
  await page
    .getByRole('button', { name: /Take cash/ })
    .first()
    .click();
  visitId = await waitForPaidVisit(page);
  await doctor.goto(`/app/opd/visits/${visitId}/consult`);
  await doctor.getByRole('button', { name: 'Start consultation' }).click();
  await doctor.getByRole('button', { name: c.saveDraft }).waitFor();
});

/** True when the element's box overlaps the save bar's box. */
async function overlapsBar(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel) as HTMLElement | null;
    const bar = document.querySelector('.consult-area-actions') as HTMLElement | null;
    if (!el || !bar) {
      return false;
    }
    const a = el.getBoundingClientRect();
    const b = bar.getBoundingClientRect();
    return a.bottom > b.top && a.top < b.bottom && a.right > b.left && a.left < b.right;
  }, selector);
}

for (const size of [
  { name: '1280x720', width: 1280, height: 720 },
  { name: '768', width: 768, height: 1024 },
  { name: '390', width: 390, height: 844 },
]) {
  test(`the save bar never covers a field at ${size.name}`, async ({ browser }) => {
    const page = await sharedSession(browser, 'doctor');
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto(`/app/opd/visits/${visitId}/consult`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: c.saveDraft }).waitFor();
    // the bar is pinned to the bottom of the screen
    const bar = page.locator('.consult-area-actions');
    // the streamed page holds a hidden copy of the bar until it has finished loading
    await expect(bar).toHaveCount(1);
    await expect(bar).toBeVisible();
    // every field of the note and the prescription: focus it (the browser scrolls it into view), then check
    const fields = page.locator(
      '.consult-grid textarea, .consult-grid input:not([type="hidden"]), .consult-grid select',
    );
    const count = await fields.count();
    expect(count).toBeGreaterThan(1);
    for (let i = 0; i < count; i += 1) {
      const field = fields.nth(i);
      if (!(await field.isVisible())) {
        continue;
      }
      await field.focus();
      await page.waitForTimeout(80);
      const marked = await field.evaluate((el) => {
        el.setAttribute('data-probe', 'yes');
        return true;
      });
      expect(marked).toBe(true);
      expect(
        await overlapsBar(page, '[data-probe="yes"]'),
        `field ${i} is under the save bar`,
      ).toBe(false);
      await field.evaluate((el) => el.removeAttribute('data-probe'));
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
}

test('keyboard: Tab reaches Save draft and Enter saves', async ({ browser }) => {
  const page = await sharedSession(browser, 'doctor');
  await page.goto(`/app/opd/visits/${visitId}/consult`, { waitUntil: 'domcontentloaded' });
  const save = page.getByRole('button', { name: c.saveDraft });
  await save.focus();
  await expect(save).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: /saved/i }).first()).toBeVisible({
    timeout: 20_000,
  });
});

test('Complete consultation asks first; Cancel keeps the draft; Complete locks the visit', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'doctor');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/app/opd/visits/${visitId}/consult`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel(c.diagnosis).fill('Seasonal cold');
  await page.getByRole('button', { name: c.complete }).click();
  const dialog = page.getByRole('dialog', { name: c.completeConfirmTitle });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: copy.kit.cancel }).click();
  await expect(page.getByRole('button', { name: c.saveDraft })).toBeVisible();
  await page.getByRole('button', { name: c.complete }).click();
  await page.getByRole('dialog').getByRole('button', { name: c.completeConfirmAction }).click();
  // locked: no draft buttons any more, and the doctor cannot edit it
  await expect(page.getByRole('button', { name: c.saveDraft })).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByRole('button', { name: c.complete })).toHaveCount(0);
});

test('the doctor sees only their own queue and opens a patient read-only (no edit controls)', async ({
  browser,
}) => {
  const page = await sharedSession(browser, 'doctor');
  await page.goto('/app/opd', { waitUntil: 'domcontentloaded' });
  const doctorCells = page.getByRole('cell', { name: /Doctor North/ });
  const total = await doctorCells.count();
  for (let i = 0; i < total; i += 1) {
    await expect(doctorCells.nth(i)).toHaveText(/Sunita Deshpande/);
  }
  await page.goto(patientUrl, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(`Doctor Probe ${stamp}`).first()).toBeVisible();
  await expect(page.locator('a[href$="/edit"]')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /New visit/ })).toHaveCount(0);
});
