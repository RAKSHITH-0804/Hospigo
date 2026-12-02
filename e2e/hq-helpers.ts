import type { Browser, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { copy } from './helpers';

/** The two seeded HQ people (docs/guides/dev-accounts.md). The password is SEED_INDIGO_PASSWORD in .env. */
export type HqWho = 'admin' | 'staff';

const HQ_EMAIL: Record<HqWho, string> = {
  admin: 'hq.admin@indigo.example.org',
  staff: 'hq.staff@indigo.example.org',
};

/** Signs in on the real login page with an EMPTY access code (HQ people have none). */
export async function hqLogin(page: Page, who: HqWho): Promise<void> {
  const password = process.env.SEED_INDIGO_PASSWORD;
  if (!password) {
    throw new Error('SEED_INDIGO_PASSWORD is missing in .env (needed for the HQ demo logins)');
  }
  await page.goto('/login');
  await page.getByLabel(copy.auth.email).fill(HQ_EMAIL[who]);
  await page.getByLabel(copy.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: copy.auth.signIn, exact: true }).click();
  await expect(page).toHaveURL(/\/admin/, { timeout: 60_000 });
}

const sessions = new Map<HqWho, { page: Page; close: () => Promise<void> }>();

/** One signed-in page per HQ person for the whole file (the login route is rate limited). */
export async function hqSession(browser: Browser, who: HqWho): Promise<Page> {
  const existing = sessions.get(who);
  if (existing) {
    return existing.page;
  }
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  await hqLogin(page, who);
  sessions.set(who, { page, close: () => context.close() });
  return page;
}

export async function closeHqSessions(): Promise<void> {
  for (const s of sessions.values()) {
    await s.close();
  }
  sessions.clear();
}

/** A short unique suffix, so a test hospital never collides with an earlier run. */
export function uniq(): string {
  return Date.now().toString(36).toUpperCase().slice(-6);
}

/** The one-time password a page shows after "{label}: {password}" (copy text ends with the password). */
export async function readTempPassword(page: Page): Promise<string> {
  const text = await page
    .getByText(/one-time password/i)
    .first()
    .innerText();
  const match = text.match(/:\s*(\S+)\s*$/);
  if (!match) {
    throw new Error('No one-time password found on the page');
  }
  return match[1];
}
