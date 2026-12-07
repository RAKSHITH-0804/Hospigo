import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { closeSessions, copy, sharedSession } from './helpers';

/**
 * Pharmacy smoke: one sign-in per person (the login route is rate limited), every tab of the Pharmacy page opened once.
 * For each tab: it loads without an error message, nothing is written to the browser console as an error, nothing
 * scrolls sideways at phone width, and the buttons that should (or should not) exist for that role are checked.
 * The tab labels and button words come from the copy file; nothing is typed here.
 */
const tabs = copy.pharmacy.tabs;
const PHONE = { width: 375, height: 812 };
const WIDE = { width: 1366, height: 768 };

const errors: string[] = [];
const watched = new WeakSet<Page>();
function watch(page: Page) {
  if (watched.has(page)) return;
  watched.add(page);
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
}

/** Opens one tab and waits until its panel has settled (no loading line left). */
async function openTab(page: Page, label: string) {
  await page.goto('/app/pharmacy');
  const tab = page.getByRole('tab', { name: label, exact: true });
  await expect(tab).toBeVisible();
  await tab.click();
  const panel = page.getByRole('tabpanel');
  await expect(panel).toBeVisible();
  await page.waitForLoadState('networkidle');
  return panel;
}

/** No error state and no danger alert in the open panel. */
async function expectNoErrorMessage(page: Page) {
  await expect(page.locator('[data-slot="error-state"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="alert"][data-tone="danger"]')).toHaveCount(0);
}

async function expectNoSidewaysScroll(page: Page) {
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(300);
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide, 'sideways scroll at phone width').toBeLessThanOrEqual(1);
  await page.setViewportSize(WIDE);
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.afterAll(async () => {
  await closeSessions();
});

test.describe('Pharmacist', () => {
  test('sees only the tabs and buttons of a pharmacist', async ({ browser }) => {
    const page = await sharedSession(browser, 'pharmacist');
    watch(page);
    await page.setViewportSize(WIDE);
    await page.goto('/app/pharmacy');
    await expect(page.getByRole('tab', { name: tabs.medicines!, exact: true })).toBeVisible();
    const names = (await page.getByRole('tab').allTextContents()).map((t) => t.trim());
    for (const key of ['inbox', 'medicines', 'stock', 'transfers', 'changes']) {
      expect(names, `tab ${key}`).toContain(tabs[key]);
    }
    // no buying side: no opening stock, no purchase orders
    expect(names).not.toContain(tabs.opening);
    expect(names).not.toContain(tabs.orders);

    await openTab(page, tabs.inbox!);
    await expectNoErrorMessage(page);
    await expectNoSidewaysScroll(page);

    // Stock: no Receive goods for a pharmacist
    await openTab(page, tabs.stock!);
    await expectNoErrorMessage(page);
    await expect(button(page, copy.pharmacy.stock.receive.button)).toHaveCount(0);
    await expectNoSidewaysScroll(page);

    await openTab(page, tabs.transfers!);
    await expectNoErrorMessage(page);
    await expect(button(page, copy.pharmacy.transfers.newButton)).toBeVisible();
    await expectNoSidewaysScroll(page);

    // Stock changes: the pharmacist counts but neither writes off, returns nor approves
    await openTab(page, tabs.changes!);
    await expectNoErrorMessage(page);
    const sections = copy.pharmacy.actions.sections;
    await expect(button(page, sections.shelf!)).toHaveCount(0);
    await expect(button(page, sections.returns!)).toHaveCount(0);
    await expect(page.getByText(copy.pharmacy.actions.audit.description)).toBeVisible();
    await expectNoSidewaysScroll(page);
    // the pharmacist may start an audit and count; there is no Approve and no Cancel for this role
    const start = button(page, copy.pharmacy.actions.audit.start);
    // the panel offers Start only once it knows whether an audit is already open
    await expect(start.or(page.getByText(copy.pharmacy.actions.audit.openTitle))).toBeVisible();
    if (await start.isVisible()) {
      await start.click(); // starting an audit opens its count sheet at once
    } else {
      await page
        .getByRole('status')
        .filter({ hasText: copy.pharmacy.actions.audit.openTitle })
        .getByRole('button', { name: copy.pharmacy.actions.audit.open, exact: true })
        .click();
    }
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('button', { name: copy.pharmacy.actions.audit.saveCounts }),
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: copy.pharmacy.actions.audit.approve }),
    ).toHaveCount(0);
    await expect(
      dialog.getByRole('button', { name: copy.pharmacy.actions.audit.cancelAudit }),
    ).toHaveCount(0);

    expect(errors, errors.join('\n')).toEqual([]);
  });
});

test.describe('PharmacyAdmin', () => {
  test('every tab loads cleanly and offers what the admin may do', async ({ browser }) => {
    const page = await sharedSession(browser, 'pharmacyadmin');
    watch(page);
    await page.setViewportSize(WIDE);
    await page.goto('/app/pharmacy');
    await expect(page.getByRole('tab', { name: tabs.medicines!, exact: true })).toBeVisible();
    const names = (await page.getByRole('tab').allTextContents()).map((t) => t.trim());
    for (const key of [
      'inbox',
      'medicines',
      'suppliers',
      'stock',
      'opening',
      'orders',
      'transfers',
      'changes',
    ]) {
      expect(names, `tab ${key}`).toContain(tabs[key]);
    }

    // Prescriptions inbox
    await openTab(page, tabs.inbox!);
    await expectNoErrorMessage(page);
    await expectNoSidewaysScroll(page);

    // Stock: receive goods is offered
    await openTab(page, tabs.stock!);
    await expectNoErrorMessage(page);
    await expect(button(page, copy.pharmacy.stock.receive.button)).toBeVisible();
    await expectNoSidewaysScroll(page);

    // Opening stock: the upload of the file
    const opening = await openTab(page, tabs.opening!);
    await expectNoErrorMessage(page);
    await expect(opening.getByText(copy.pharmacy.opening.uploadLabel)).toBeVisible();
    await expectNoSidewaysScroll(page);

    // Purchase orders: a new order
    await openTab(page, tabs.orders!);
    await expectNoErrorMessage(page);
    await expect(button(page, copy.pharmacy.orders.newButton)).toBeVisible();
    await expectNoSidewaysScroll(page);

    // Transfers: a new transfer
    await openTab(page, tabs.transfers!);
    await expectNoErrorMessage(page);
    await expect(button(page, copy.pharmacy.transfers.newButton)).toBeVisible();
    await expectNoSidewaysScroll(page);

    // Stock changes: all three sections, write-off and return for the admin
    const changes = await openTab(page, tabs.changes!);
    await expectNoErrorMessage(page);
    const sections = copy.pharmacy.actions.sections;
    for (const key of ['shelf', 'returns', 'audit']) {
      await expect(button(page, sections[key]!)).toBeVisible();
    }
    await expect(
      changes.getByRole('button', { name: copy.pharmacy.actions.shelf.writeOff }).first(),
    ).toBeVisible();
    await expectNoSidewaysScroll(page);
    await button(page, sections.returns!).click();
    await expect(button(page, copy.pharmacy.actions.returns.newButton)).toBeVisible();
    await expectNoErrorMessage(page);
    await expectNoSidewaysScroll(page);
    // the audit: start one, the count sheet opens with the admin's Approve and Cancel; then cancel it again
    await button(page, sections.audit!).click();
    await expectNoErrorMessage(page);
    const start = button(page, copy.pharmacy.actions.audit.start);
    const dialog = page.getByRole('dialog');
    // the panel offers Start only once it knows whether an audit is already open
    await expect(start.or(page.getByText(copy.pharmacy.actions.audit.openTitle))).toBeVisible();
    if (await start.isVisible()) {
      await start.click(); // starting an audit opens its count sheet at once
    } else {
      await page
        .getByRole('button', { name: copy.pharmacy.actions.audit.open, exact: true })
        .first()
        .click();
    }
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: copy.pharmacy.actions.audit.saveCounts }),
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: copy.pharmacy.actions.audit.approve }),
    ).toBeVisible();
    await dialog.getByRole('button', { name: copy.pharmacy.actions.audit.cancelAudit }).click();
    await expect(
      dialog.getByRole('button', { name: copy.pharmacy.actions.audit.approve }),
    ).toHaveCount(0);
    await expectNoErrorMessage(page);

    expect(errors, errors.join('\n')).toEqual([]);
  });
});
