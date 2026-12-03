/**
 * @jest-environment node
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { assertFixtureDatabase, databaseNameOf } from './fixture-seed-guard';

const apiRoot = path.resolve(__dirname, '../..');

describe('the test fixtures can only be written to the test database', () => {
  it('reads the database name of a URL without the rest', () => {
    expect(databaseNameOf('postgresql://u:secret@127.0.0.1:5432/hospigo')).toBe('hospigo');
    expect(databaseNameOf('not a url')).toBe('');
  });

  it.each([
    'postgresql://u:p@127.0.0.1:5432/hospigo_test',
    'postgresql://u:p@127.0.0.1:5432/hospigo_test_ab12',
  ])('accepts %s', (url) => {
    expect(() => assertFixtureDatabase(url)).not.toThrow();
  });

  it.each([
    ['the development database', 'postgresql://u:p@127.0.0.1:5432/hospigo'],
    ['the old demo database', 'postgresql://u:p@127.0.0.1:5432/hospigo_demo'],
    ['a production-like name', 'postgresql://u:p@db.example.org:5432/hospigo_prod'],
    ['a look-alike (test as a prefix)', 'postgresql://u:p@127.0.0.1:5432/hospigo_testing'],
    ['a look-alike (upper case)', 'postgresql://u:p@127.0.0.1:5432/HOSPIGO_TEST'],
    ['no database in the URL', 'postgresql://u:p@127.0.0.1:5432'],
    ['a broken URL', 'garbage'],
    ['no URL at all', undefined],
  ])('refuses %s, and says what to use instead', (_name, url) => {
    expect(() => assertFixtureDatabase(url)).toThrow(/hospigo_test.*npm run dev:reset/s);
  });

  it('the error never shows the password of the URL', () => {
    try {
      assertFixtureDatabase('postgresql://u:topsecretpw@127.0.0.1:5432/hospigo');
    } catch (error) {
      expect(String(error)).not.toContain('topsecretpw');
    }
  });

  describe('the real commands (they stop before any connection is made)', () => {
    // port 1 refuses a connection: if a guard failed, the command would fail on the connection instead
    const run = (script: string, env: Record<string, string>) =>
      spawnSync('npx', ['tsx', script], {
        cwd: apiRoot,
        shell: true,
        encoding: 'utf8',
        timeout: 60_000,
        env: { ...process.env, NODE_ENV: 'development', ...env },
      });
    const devUrl = 'postgresql://hospigo_owner:x@127.0.0.1:1/hospigo';

    it('prisma:seed-fixtures refuses the development database', () => {
      const result = run('prisma/seed-fixtures.ts', { DATABASE_URL_OWNER: devUrl });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toMatch(/only be written to hospigo_test/);
    });

    it('prisma:seed-browser-people refuses the development database', () => {
      const result = run('scripts/seed-browser-people.ts', {
        DATABASE_URL_OWNER_TEST: devUrl,
        DATABASE_URL_OWNER: devUrl,
        SEED_STAFF_PASSWORD: 'x',
      });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toMatch(/only be written to hospigo_test/);
    });
  });

  it('prisma:seed is reference data only: it does not even import the fixtures', () => {
    const source = readFileSync(path.join(apiRoot, 'prisma/seed.ts'), 'utf8');
    expect(source).toContain('seedReferenceData');
    expect(source).not.toMatch(/dev-tenants|seedDevTenants|dev-patients|pharmacy-dev/);
  });

  it('the fixtures are not given a Pharmacy login by the seed any more', () => {
    const source = readFileSync(path.join(apiRoot, 'prisma/seeds/dev-tenants.ts'), 'utf8');
    expect(source).not.toMatch(/seedDevPharmacyStaff|pharmacy-dev/);
  });
});
