/**
 * The name of the test database, in ONE place for the scripts and the browser tests.
 * (The API has the same rule in apps/api/src/database/test-db-name.ts; a test keeps the two equal.)
 *
 * Default: hospigo_test. A second developer sets HOSPIGO_TEST_DB=hospigo_test_<suffix> (lower case
 * letters and digits) so two people never share one test database. Anything else is refused, so a
 * mistake can never point a test rebuild at the dev database or at another database.
 */
export const DEFAULT_TEST_DB = 'hospigo_test';
export const TEST_DB_NAME_PATTERN = /^hospigo_test(_[a-z0-9]+)?$/;

/** True for hospigo_test and hospigo_test_<suffix> only. */
export function isAllowedTestDbName(name) {
  return typeof name === 'string' && TEST_DB_NAME_PATTERN.test(name);
}

/** The test database of this machine: HOSPIGO_TEST_DB when set, else hospigo_test. Throws on a bad name. */
export function testDbName(env = process.env) {
  const raw = env.HOSPIGO_TEST_DB;
  if (raw === undefined || raw === '') {
    return DEFAULT_TEST_DB;
  }
  if (!isAllowedTestDbName(raw)) {
    throw new Error(
      `HOSPIGO_TEST_DB must be hospigo_test or hospigo_test_<suffix> (lower case letters and digits); got "${raw}".`,
    );
  }
  return raw;
}

/** True when a connection URL ends in the test database of this machine. */
export function urlTargetsTestDb(url, env = process.env) {
  try {
    return new URL(url).pathname.replace(/^\//, '') === testDbName(env);
  } catch {
    return false;
  }
}
