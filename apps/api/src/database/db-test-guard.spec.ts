import { readFileSync } from 'node:fs';
import path from 'node:path';
import { assertTestDatabaseEnv } from './db-test.util';
import { testDbName } from './test-db-name';

const url = (db: string) => `postgresql://u:p@127.0.0.1:5432/${db}`;
const envOf = (db: string, over: Record<string, string | undefined> = {}): NodeJS.ProcessEnv => ({
  DATABASE_URL: url(db),
  DATABASE_URL_OWNER: url(db),
  DATABASE_URL_HQ: url(db),
  DATABASE_URL_PATIENT: url(db),
  ...over,
});

describe('assertTestDatabaseEnv (specs that boot the whole app)', () => {
  it('accepts all four URLs on the test database', () => {
    expect(() => assertTestDatabaseEnv(envOf(testDbName()))).not.toThrow();
  });

  it('refuses the development database, for each URL on its own', () => {
    for (const key of [
      'DATABASE_URL',
      'DATABASE_URL_OWNER',
      'DATABASE_URL_HQ',
      'DATABASE_URL_PATIENT',
    ]) {
      expect(() => assertTestDatabaseEnv(envOf(testDbName(), { [key]: url('hospigo') }))).toThrow(
        new RegExp(`${key} points at "hospigo"`),
      );
    }
  });

  it('refuses a missing URL and a look-alike name', () => {
    expect(() =>
      assertTestDatabaseEnv(envOf(testDbName(), { DATABASE_URL_HQ: undefined })),
    ).toThrow(/DATABASE_URL_HQ is not set/);
    expect(() => assertTestDatabaseEnv(envOf('hospigo_test_other_copy'))).toThrow(/Refusing/);
  });

  it('the showcase spec calls it before it boots the app', () => {
    const text = readFileSync(path.join(__dirname, 'showcase', 'showcase-setup.spec.ts'), 'utf8');
    expect(text.indexOf('assertTestDatabaseEnv()')).toBeGreaterThan(-1);
    expect(text.indexOf('assertTestDatabaseEnv()')).toBeLessThan(text.indexOf('bootApp('));
  });
});
