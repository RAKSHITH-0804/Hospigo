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

/**
 * The browser fixture hospital was made before the Radiology reception permissions existed. This gives its Receptionist the
 * scan permissions (hospigo_test only; it refuses any other database), so the Scan status screen has rows to show.
 */
export async function giveReceptionScanRights(email: string): Promise<void> {
  const url = process.env.DATABASE_URL_OWNER_TEST;
  if (!url || !urlTargetsTestDb(url)) {
    throw new Error('DATABASE_URL_OWNER_TEST must point at the test database');
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('BEGIN');
    const roles = await client.query(
      `SELECT ra.tenant_id, ra.role_id FROM role_assignments ra
       JOIN users u ON u.id = ra.user_id AND u.tenant_id = ra.tenant_id WHERE u.email = $1`,
      [email],
    );
    for (const row of roles.rows) {
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [row.tenant_id]);
      await client.query(
        `INSERT INTO role_permissions (id, tenant_id, role_id, permission_id, updated_at)
         SELECT 'rp_e2e_' || substr(md5(random()::text), 1, 10), $1, $2, p.id, now() FROM permissions p
         WHERE p.code IN ('radiology.orders.create', 'radiology.bills.collect', 'radiology.bills.read',
                          'radiology.status.read', 'radiology.report.read')
           AND NOT EXISTS (SELECT 1 FROM role_permissions x WHERE x.role_id = $2 AND x.permission_id = p.id)`,
        [row.tenant_id, row.role_id],
      );
    }
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
}
