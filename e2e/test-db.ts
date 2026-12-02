import { Client } from 'pg';
import { urlTargetsTestDb } from '../scripts/db/test-db-name.mjs';

/**
 * The HQ browser tests onboard hospitals through the product, which (rightly) makes real hospitals.
 * The test database rebuild refuses to run over a hospital that is not marked as a test hospital, so
 * the tests mark theirs when they finish. Only ever touches `hospigo_test` (it refuses any other name).
 */
export async function markE2eHospitalsAsTest(prefix: string): Promise<number> {
  const url = process.env.DATABASE_URL_OWNER_TEST;
  if (!url || !urlTargetsTestDb(url)) {
    throw new Error(
      'DATABASE_URL_OWNER_TEST must point at the test database (hospigo_test or HOSPIGO_TEST_DB)',
    );
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const result = await client.query(
      'UPDATE hospitals SET is_test = true WHERE code LIKE $1 AND is_test = false',
      [`${prefix}%`],
    );
    return result.rowCount ?? 0;
  } finally {
    await client.end();
  }
}
