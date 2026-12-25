import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { MODULES } from '../../prisma/seeds/modules';
import { createOwnerPrisma, createPgClient, requireTestDatabaseUrl } from './db-test.util';

loadEnv({ path: path.resolve(process.cwd(), '../../.env') });
loadEnv({ path: path.resolve(process.cwd(), '.env') });

const SQL = fs.readFileSync(
  path.resolve(__dirname, '../../prisma/migrations/20261231200000_billing_module/migration.sql'),
  'utf8',
);

/**
 * The Billing module migration switches Billing on for who already had a module that takes money. It already ran
 * on this database (before these hospitals existed), so its own statements are run again on them, inside a
 * transaction that is rolled back.
 */
describe('billing module migration (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(120_000);
  const owner = createOwnerPrisma();
  const stamp = Date.now();

  type Held = { code: string; sub?: boolean; branch?: 'on' | 'off' | 'indigoOff' | 'restricted' };
  type Made = { tenant: string; main: string; east: string };

  async function moduleId(code: string): Promise<string> {
    const row = await owner.module.upsert({
      where: { code },
      create: { code, name: code },
      update: {},
    });
    return row.id;
  }

  async function hospital(label: string, main: Held[], east: Held[] = []): Promise<Made> {
    const created = await owner.hospital.create({
      data: {
        code: `BMM_${label}_${stamp}`,
        name: `Billing backfill ${label}`,
        isTest: true,
        branches: {
          create: [
            { code: 'MAIN', name: 'Main', isMain: true, accessCode: `bmm-${label}-m-${stamp}` },
            { code: 'EAST', name: 'East', accessCode: `bmm-${label}-e-${stamp}` },
          ],
        },
      },
      include: { branches: true },
    });
    const made = {
      tenant: created.id,
      main: created.branches.find((b) => b.code === 'MAIN')!.id,
      east: created.branches.find((b) => b.code === 'EAST')!.id,
    };
    for (const [branchId, held] of [
      [made.main, main],
      [made.east, east],
    ] as const) {
      for (const h of held) {
        const id = await moduleId(h.code);
        await owner.hospitalModuleSubscription.upsert({
          where: { tenantId_moduleId: { tenantId: made.tenant, moduleId: id } },
          create: { tenantId: made.tenant, moduleId: id, isActive: h.sub ?? true },
          update: {},
        });
        if (!h.branch) continue;
        await owner.branchModule.create({
          data: {
            tenantId: made.tenant,
            branchId,
            moduleId: id,
            isActive: h.branch !== 'off',
            enabledByIndigo: h.branch !== 'indigoOff',
            restrictedByHospital: h.branch === 'restricted',
          },
        });
      }
    }
    return made;
  }

  afterAll(async () => {
    await owner.$disconnect();
  });

  it('is in the module catalog of the reference seed', () => {
    expect(MODULES).toContainEqual({ code: 'BILLING', name: 'Billing' });
  });

  it('switches Billing on where a module that takes money is on, and nowhere else', async () => {
    const each = [];
    for (const code of ['OPD', 'IPD', 'RADIOLOGY', 'PHARMACY']) {
      each.push(await hospital(code, [{ code, branch: 'on' }]));
    }
    // one branch works, the other has the module switched off in its three ways over three hospitals
    const half = [];
    for (const state of ['off', 'indigoOff', 'restricted'] as const) {
      half.push(
        await hospital(state, [{ code: 'OPD', branch: 'on' }], [{ code: 'OPD', branch: state }]),
      );
    }
    const none = await hospital('LAB', [{ code: 'LAB', branch: 'on' }]);
    const gone = await hospital('GONE', [{ code: 'OPD', sub: false, branch: 'on' }]);
    const bare = await hospital('BARE', []);
    const noBranch = await hospital('HELD', [{ code: 'IPD' }]);

    const client = createPgClient('owner');
    await client.connect();
    try {
      const snapshot = async (h: Made) => {
        const rows = await client.query<{ code: string; branch: string | null; on: boolean }>(
          `SELECT m.code, NULL AS branch, s.is_active AS on FROM hospital_module_subscriptions s
             JOIN modules m ON m.id = s.module_id WHERE s.tenant_id = $1
           UNION ALL
           SELECT m.code, b.branch_id, b.is_active AND b.enabled_by_indigo AND NOT b.restricted_by_hospital
             FROM branch_modules b JOIN modules m ON m.id = b.module_id WHERE b.tenant_id = $1
           ORDER BY 1, 2`,
          [h.tenant],
        );
        return rows.rows;
      };
      const billing = async (h: Made) => {
        const rows = (await snapshot(h)).filter((r) => r.code === 'BILLING');
        return {
          held: rows.some((r) => r.branch === null && r.on),
          branches: rows
            .filter((r) => r.branch !== null && r.on)
            .map((r) => r.branch)
            .sort(),
        };
      };

      await client.query('BEGIN');
      const before = await Promise.all([none, gone, bare].map(snapshot));
      await client.query(SQL);
      for (const h of each) {
        expect(await billing(h)).toEqual({ held: true, branches: [h.main] });
      }
      for (const h of half) {
        expect(await billing(h)).toEqual({ held: true, branches: [h.main] });
      }
      expect(await billing(noBranch)).toEqual({ held: true, branches: [] });
      expect(await Promise.all([none, gone, bare].map(snapshot))).toEqual(before);
      // a second run changes nothing
      const once = await snapshot(each[0]!);
      await client.query(SQL);
      expect(await snapshot(each[0]!)).toEqual(once);
      await client.query('ROLLBACK');
    } finally {
      await client.end();
    }
  });

  it('stops loudly for a role that row level security would hide every hospital from', async () => {
    const guard = SQL.slice(SQL.indexOf('DO $$'), SQL.indexOf('END $$;') + 'END $$;'.length);
    expect(guard).toContain('rolbypassrls');
    const app = createPgClient('app');
    await app.connect();
    try {
      await expect(app.query(guard)).rejects.toThrow(/held back by row level security/);
    } finally {
      await app.end();
    }
  });
});
