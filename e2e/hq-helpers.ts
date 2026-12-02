import zlib from 'node:zlib';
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

/**
 * The one-time password a page shows. Two shapes exist: the onboarding result shows it masked until
 * Show is pressed (SecretField); the Super Admin and HQ Staff screens show a line "{label}: {password}".
 */
export async function readTempPassword(page: Page): Promise<string> {
  const show = page.getByRole('button', { name: 'Show', exact: true });
  const line = page.getByText(/shown once/i).first();
  await line.or(show).first().waitFor({ state: 'visible', timeout: 30_000 });
  if (await show.isVisible()) {
    await show.click();
    const value = await page.getByRole('textbox', { name: 'Temporary password' }).innerText();
    return value.trim();
  }
  const text = await line.innerText();
  const match = text.match(/:\s*(\S+)\s*$/);
  if (!match) {
    throw new Error('No one-time password found on the page');
  }
  return match[1];
}

/** A real, decodable PNG (solid colour), so the browser can draw it. Test use only. */
export function makeRealPng(width: number, height: number, rgb: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([head, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(width).fill(rgb).flat())]);
  const raw = Buffer.concat(Array(height).fill(row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
