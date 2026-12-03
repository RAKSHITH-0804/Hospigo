import { isAllowedTestDbName } from '../database/test-db-name';

/** The database name of a Postgres URL (no password is read or printed). */
export function databaseNameOf(url: string): string {
  try {
    return new URL(url).pathname.replace(/^\//, '');
  } catch {
    return '';
  }
}

/**
 * The test fixtures (hospitals with fixed names, logins and ids that the Jest, Postman and browser tests
 * depend on) may be written to the test database ONLY: hospigo_test or hospigo_test_<suffix>. Anything
 * else, the development database included, is refused before a connection is made. Development data
 * comes from npm run dev:reset instead.
 */
export function assertFixtureDatabase(url: string | undefined): void {
  const name = url ? databaseNameOf(url) : '';
  if (!isAllowedTestDbName(name)) {
    throw new Error(
      `The test fixtures can only be written to hospigo_test (or hospigo_test_<suffix>), not to "${name || 'no database'}". For development data use npm run dev:reset.`,
    );
  }
}
