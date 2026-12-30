import { expect, test, type Page } from '@playwright/test';
import { copy, signedIn } from './helpers';

/**
 * The scan window offers every active item of the branch, not only the first page of the list (25). Thirty items are
 * added through the web route, the last one by name is picked in an open scan (nothing is saved), then all thirty are
 * switched off again so other specs see the stock as before.
 */
const work = copy.radiology.work;
const names = Array.from(
  { length: 30 },
  (_, i) => `Ultrasound gel pack ${String(i + 1).padStart(2, '0')}`,
);
const stamp = Date.now().toString(36).slice(-5).toUpperCase();

const send = (page: Page, method: string, url: string, body: unknown) =>
  page.evaluate(
    async (req) => {
      // every browser write names the branch its page was rendered for
      const active = (await (await fetch('/api/auth/active-branch')).json()) as {
        branchId: string;
      };
      const res = await fetch(req.url, {
        method: req.method,
        headers: { 'content-type': 'application/json', 'x-hospigo-branch': active.activeBranchId },
        body: JSON.stringify(req.body),
      });
      return { status: res.status, data: (await res.json()) as { id: string } };
    },
    { method, url, body },
  );

test('the scan window can pick an item beyond the first 25', async ({ browser }) => {
  const admin = await signedIn(browser, 'radioadmin');
  const ids: { id: string; name: string }[] = [];
  try {
    for (const [i, name] of names.entries()) {
      const code = `UG${stamp}${i}`;
      const made = await send(admin.page, 'POST', '/api/staff/radiology/consumables', {
        code,
        name,
        kind: 'FILM',
        unit: 'PACK',
        openingQuantity: 5,
        lowStockLevel: 0,
      });
      expect(made.status, JSON.stringify(made.data)).toBeLessThan(300);
      ids.push({ id: made.data.id, name });
    }

    const tech = await signedIn(browser, 'radiotech');
    await tech.page.goto('/app/radiology/worklist');
    await tech.page
      .getByRole('button', { name: /^Open the scan of / })
      .first()
      .click();
    const dialog = tech.page.getByRole('dialog');
    await dialog.getByRole('button', { name: work.usageAdd }).click();
    const picker = dialog.getByLabel(work.usageItemLabel);
    const last = ids[ids.length - 1]!;
    await expect(picker.locator(`option[value="${last.id}"]`)).toHaveCount(1);
    await picker.selectOption(last.id);
    await expect(picker).toHaveValue(last.id);
    for (const made of ids) {
      await expect(picker.locator(`option[value="${made.id}"]`)).toHaveCount(1);
    }
    await tech.close();
  } finally {
    for (const made of ids) {
      await send(admin.page, 'PUT', `/api/staff/radiology/consumables/${made.id}`, {
        name: made.name,
        kind: 'FILM',
        unit: 'PACK',
        lowStockLevel: 0,
        active: false,
      });
    }
    await admin.close();
  }
});
