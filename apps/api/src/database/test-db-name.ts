/**
 * The name of the test database, as the API guards see it. The same rule is in
 * scripts/db/test-db-name.mjs (used by the scripts and the browser tests); test-db-name.spec.ts keeps
 * the two equal.
 *
 * Default: hospigo_test. A second developer sets HOSPIGO_TEST_DB=hospigo_test_<suffix> (lower case
 * letters and digits). Anything else is refused, so no mistake can point a rebuild at another database.
 */
export const DEFAULT_TEST_DB = 'hospigo_test';
export const TEST_DB_NAME_PATTERN = /^hospigo_test(_[a-z0-9]+)?$/;

/** True for hospigo_test and hospigo_test_<suffix> only. */
export function isAllowedTestDbName(name: unknown): boolean {
  return typeof name === 'string' && TEST_DB_NAME_PATTERN.test(name);
}

/** The test database of this machine: HOSPIGO_TEST_DB when set, else hospigo_test. Throws on a bad name. */
export function testDbName(env: NodeJS.ProcessEnv = process.env): string {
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
