/**
 * Optional helper: an ISOLATED stack for the browser tests, so they never touch your dev servers or
 * your dev database. It starts the built API on port 3100 and the web app on port 3101, both
 * pointed at `hospigo_test` (the database that Jest uses). A second developer sets, in his own
 * terminal, HOSPIGO_TEST_DB=hospigo_test_<suffix>, E2E_API_PORT and E2E_WEB_PORT first. Seed the demo users into it first:
 *
 *   npm run e2e:seed-test      (once; fake demo hospitals only, marked as test hospitals)
 *   npm run build -w @hospigo/api
 *   npm run e2e:stack          (leave it running)
 *   $env:E2E_BASE_URL="http://127.0.0.1:3101"; npm run e2e
 *
 * Passwords and URLs come from `.env`; nothing secret is printed or written anywhere.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { testDbName } from '../scripts/db/test-db-name.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(here, '..', '.env') });

// hospigo_test unless HOSPIGO_TEST_DB=hospigo_test_<suffix> is set (a second developer).
const STACK_DB = testDbName();
// Ports: 3100 (API) and 3101 (web) unless E2E_API_PORT / E2E_WEB_PORT are set.
const API_PORT = String(process.env.E2E_API_PORT || 3100);
const WEB_PORT = String(process.env.E2E_WEB_PORT || 3101);
for (const [k, v] of [
  ['E2E_API_PORT', API_PORT],
  ['E2E_WEB_PORT', WEB_PORT],
]) {
  if (!/^\d{2,5}$/.test(v) || Number(v) < 1024 || Number(v) > 65535) {
    throw new Error(`${k} must be a port number from 1024 to 65535 (got "${v}")`);
  }
}

function testUrl(key, fallbackKey) {
  const raw = process.env[key] || (fallbackKey ? process.env[fallbackKey] : undefined);
  if (!raw) {
    throw new Error(`${key} is required (set it in .env)`);
  }
  const u = new URL(raw);
  u.pathname = `/${STACK_DB}`;
  return u.toString();
}

const root = path.resolve(here, '..');
const common = {
  ...process.env,
  NODE_ENV: 'development',
  DATABASE_URL: testUrl('DATABASE_URL_TEST', 'DATABASE_URL'),
  DATABASE_URL_OWNER: testUrl('DATABASE_URL_OWNER_TEST', 'DATABASE_URL_OWNER'),
  DATABASE_URL_HQ: testUrl('DATABASE_URL_HQ'),
  DATABASE_URL_PATIENT: testUrl('DATABASE_URL_PATIENT'),
  // The browser suite signs in many times a minute from one address; this stack is for tests only.
  AUTH_IP_RATE_LIMIT_PER_MIN: process.env.AUTH_IP_RATE_LIMIT_PER_MIN || '300',
  // the Pharmacy route limits are for people, not for the browser and Postman suites on this stack
  PHARMACY_RATE_LIMIT_WRITE_PER_MIN: process.env.PHARMACY_RATE_LIMIT_WRITE_PER_MIN || '1000',
  PHARMACY_RATE_LIMIT_UPLOAD_PER_MIN: process.env.PHARMACY_RATE_LIMIT_UPLOAD_PER_MIN || '1000',
  PHARMACY_RATE_LIMIT_EXPORT_PER_MIN: process.env.PHARMACY_RATE_LIMIT_EXPORT_PER_MIN || '1000',
};

const api = spawn('node', [path.join(root, 'apps/api/dist/main.js')], {
  cwd: path.join(root, 'apps/api'),
  env: { ...common, API_PORT, CORS_ORIGIN: `http://127.0.0.1:${WEB_PORT}` },
  stdio: 'inherit',
});
const web = spawn(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['next', 'dev', '--port', WEB_PORT],
  {
    cwd: path.join(root, 'apps/web'),
    env: {
      ...common,
      API_INTERNAL_URL: `http://127.0.0.1:${API_PORT}`,
      APP_URL: `http://127.0.0.1:${WEB_PORT}`,
      NEXT_DIST_DIR: '.next-e2e',
    },
    stdio: 'inherit',
    shell: process.platform === 'win32',
  },
);
for (const child of [api, web]) {
  child.on('exit', (code) => {
    console.log(`child exited with ${code}; stopping the test stack`);
    api.kill();
    web.kill();
    process.exit(code ?? 0);
  });
}
process.on('SIGINT', () => {
  api.kill();
  web.kill();
  process.exit(0);
});
