import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import type { Client } from 'pg';
import {
  createOwnerPrisma,
  createPgClient,
  requireTestDatabaseUrl,
  withTenant,
} from './db-test.util';

loadEnv({ path: path.resolve(__dirname, '../../../../.env') });

const TABLES = ['medicines', 'pharmacy_branch_medicines'] as const;

/**
 * Pharmacy P1-1, the database part: the migration's defaults and checks, the branch subset table, row level
 * security and who may do what (hospigo_test only; nothing here touches another database).
 */
describe('pharmacy medicine master: migration, RLS and privileges (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(120_000);
  const owner = createOwnerPrisma();
  const stamp = Date.now();
  let app: Client;
  let ownerClient: Client;
  let A: { id: string; branch: string; medicine: string };
  let B: { id: string; branch: string; medicine: string };

  async function makeHospital(label: string) {
    const hospital = await owner.hospital.create({
      data: { code: `PMD_${label}_${stamp}`, name: `Medicine ${label}`, isTest: true },
    });
    const branch = await owner.branch.create({
      data: {
        tenantId: hospital.id,
        code: `B${label}`,
        name: `Branch ${label}`,
        accessCode: `pmd-${label.toLowerCase()}-${stamp}`,
        isMain: true,
      },
    });
    const medicine = await owner.medicine.create({
      data: { tenantId: hospital.id, code: `M_${label}`, name: `Medicine ${label}` },
    });
    return { id: hospital.id, branch: branch.id, medicine: medicine.id };
  }

  beforeAll(async () => {
    A = await makeHospital('A');
    B = await makeHospital('B');
    app = createPgClient('app');
    ownerClient = createPgClient('owner');
    await app.connect();
    await ownerClient.connect();
  });

  afterAll(async () => {
    await app.end();
    await ownerClient.end();
    for (const h of [A, B]) {
      await owner.pharmacyBranchMedicine.deleteMany({ where: { tenantId: h.id } });
      await owner.medicine.deleteMany({ where: { tenantId: h.id } });
      await owner.branch.deleteMany({ where: { tenantId: h.id } });
      await owner.hospital.delete({ where: { id: h.id } });
    }
    await owner.$disconnect();
  });

  describe('medicines columns', () => {
    it('a row written the old way (no new column named) gets the defaults', async () => {
      await ownerClient.query(
        `INSERT INTO medicines (id, tenant_id, code, name, updated_at) VALUES ($1, $2, $3, 'Old row', now())`,
        [`old${stamp}`, A.id, `OLD_${stamp}`],
      );
      const r = await ownerClient.query(
        `SELECT pack_size, schedule::text AS schedule, reorder_level, strength, unit, manufacturer, hsn_code
           FROM medicines WHERE id = $1`,
        [`old${stamp}`],
      );
      expect(r.rows[0]).toEqual({
        pack_size: 1,
        schedule: 'NONE',
        reorder_level: 0,
        strength: null,
        unit: null,
        manufacturer: null,
        hsn_code: null,
      });
    });

    it('a pack size below 1, a negative reorder level and an unknown schedule are refused', async () => {
      const bad = async (set: string) => {
        await expect(
          ownerClient.query(`UPDATE medicines SET ${set} WHERE id = $1`, [A.medicine]),
        ).rejects.toThrow();
      };
      await bad('pack_size = 0');
      await bad('pack_size = -5');
      await bad('reorder_level = -1');
      await bad(`schedule = 'X'::medicine_schedule`);
      // the good values are accepted
      await ownerClient.query(
        `UPDATE medicines SET pack_size = 10, reorder_level = 0, schedule = 'H1' WHERE id = $1`,
        [A.medicine],
      );
      const r = await ownerClient.query(
        `SELECT pack_size, schedule::text AS s FROM medicines WHERE id = $1`,
        [A.medicine],
      );
      expect(r.rows[0]).toEqual({ pack_size: 10, s: 'H1' });
    });
  });

  describe('branch subset table', () => {
    it('is on by default, one row per medicine and branch', async () => {
      const row = await owner.pharmacyBranchMedicine.create({
        data: { tenantId: A.id, branchId: A.branch, medicineId: A.medicine },
      });
      expect(row.enabled).toBe(true);
      await expect(
        owner.pharmacyBranchMedicine.create({
          data: { tenantId: A.id, branchId: A.branch, medicineId: A.medicine },
        }),
      ).rejects.toThrow();
    });

    it('a branch or a medicine of ANOTHER hospital is refused by the database', async () => {
      await expect(
        owner.pharmacyBranchMedicine.create({
          data: { tenantId: A.id, branchId: B.branch, medicineId: A.medicine },
        }),
      ).rejects.toThrow();
      await expect(
        owner.pharmacyBranchMedicine.create({
          data: { tenantId: A.id, branchId: A.branch, medicineId: B.medicine },
        }),
      ).rejects.toThrow();
    });
  });

  describe('row level security', () => {
    it('both tables keep row level security forced', async () => {
      const r = await ownerClient.query(
        `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
          WHERE relname = ANY($1) AND relkind = 'r' ORDER BY relname`,
        [[...TABLES]],
      );
      expect(r.rows).toEqual([
        { relname: 'medicines', relrowsecurity: true, relforcerowsecurity: true },
        { relname: 'pharmacy_branch_medicines', relrowsecurity: true, relforcerowsecurity: true },
      ]);
    });

    it('hospital A sees none of hospital B, and an unset hospital sees nothing', async () => {
      for (const table of TABLES) {
        const asA = await withTenant(
          app,
          A.id,
          async () =>
            (await app.query(`SELECT 1 FROM ${table} WHERE tenant_id = $1`, [B.id])).rowCount,
        );
        const unset = await withTenant(
          app,
          null,
          async () => (await app.query(`SELECT 1 FROM ${table}`)).rowCount,
        );
        expect({ table, asA, unset }).toEqual({ table, asA: 0, unset: 0 });
      }
    });

    it('direct writes into another hospital are refused or change nothing', async () => {
      // insert with the other hospital's id
      await expect(
        withTenant(app, A.id, () =>
          app.query(
            `INSERT INTO pharmacy_branch_medicines (id, tenant_id, branch_id, medicine_id, updated_at)
             VALUES ($1, $2, $3, $4, now())`,
            [`x${stamp}`, B.id, B.branch, B.medicine],
          ),
        ),
      ).rejects.toThrow();
      // update and the new-column update on the other hospital's row: zero rows
      const updated = await withTenant(
        app,
        A.id,
        async () =>
          (
            await app.query(
              `UPDATE medicines SET pack_size = 99, reorder_level = 5 WHERE id = $1`,
              [B.medicine],
            )
          ).rowCount,
      );
      expect(updated).toBe(0);
      const stillOne = await ownerClient.query(`SELECT pack_size FROM medicines WHERE id = $1`, [
        B.medicine,
      ]);
      expect(stillOne.rows[0]).toEqual({ pack_size: 1 });
      // an unset hospital cannot write at all
      await expect(
        withTenant(app, null, () =>
          app.query(`UPDATE pharmacy_branch_medicines SET enabled = false`),
        ),
      ).resolves.toBeDefined();
      const flags = await ownerClient.query(
        `SELECT count(*)::int AS n FROM pharmacy_branch_medicines WHERE enabled = false AND tenant_id = $1`,
        [A.id],
      );
      expect(flags.rows[0]).toEqual({ n: 0 });
    });
  });

  describe('who may do what', () => {
    const priv = async (role: string, table: string, kind: string) =>
      (await ownerClient.query(`SELECT has_table_privilege($1, $2, $3) AS ok`, [role, table, kind]))
        .rows[0].ok as boolean;

    it('the application login reads and writes both tables, and never deletes', async () => {
      for (const table of TABLES) {
        expect({ table, select: await priv('hospigo_app', table, 'SELECT') }).toEqual({
          table,
          select: true,
        });
        expect({ table, insert: await priv('hospigo_app', table, 'INSERT') }).toEqual({
          table,
          insert: true,
        });
        expect({ table, update: await priv('hospigo_app', table, 'UPDATE') }).toEqual({
          table,
          update: true,
        });
        expect({ table, del: await priv('hospigo_app', table, 'DELETE') }).toEqual({
          table,
          del: false,
        });
      }
      for (const column of [
        'strength',
        'unit',
        'pack_size',
        'manufacturer',
        'schedule',
        'hsn_code',
        'reorder_level',
      ]) {
        const r = await ownerClient.query(
          `SELECT has_column_privilege('hospigo_app', 'medicines', $1, 'SELECT') AS s,
                  has_column_privilege('hospigo_app', 'medicines', $1, 'UPDATE') AS u`,
          [column],
        );
        expect({ column, ...r.rows[0] }).toEqual({ column, s: true, u: true });
      }
    });

    it('the owner login holds everything', async () => {
      for (const table of TABLES) {
        for (const kind of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
          expect({ table, kind, ok: await priv('hospigo_owner', table, kind) }).toEqual({
            table,
            kind,
            ok: true,
          });
        }
      }
    });

    it('HQ, security and patient logins hold nothing on either table', async () => {
      const roles = (
        await ownerClient.query(`SELECT rolname FROM pg_roles WHERE rolname = ANY($1)`, [
          ['hospigo_hq', 'hospigo_security', 'hospigo_patient'],
        ])
      ).rows.map((r) => r.rolname as string);
      expect(roles).toEqual(expect.arrayContaining(['hospigo_hq', 'hospigo_security']));
      for (const role of roles) {
        for (const table of TABLES) {
          for (const kind of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
            expect({ role, table, kind, ok: await priv(role, table, kind) }).toEqual({
              role,
              table,
              kind,
              ok: false,
            });
          }
        }
      }
    });

    it('a real HQ connection is refused on both tables', async () => {
      const hq = createPgClient('hq');
      await hq.connect();
      try {
        for (const table of TABLES) {
          await expect(hq.query(`SELECT 1 FROM ${table}`)).rejects.toThrow(/permission denied/);
        }
      } finally {
        await hq.end();
      }
    });

    it('the application login cannot delete a branch setting', async () => {
      await expect(
        withTenant(app, A.id, () => app.query(`DELETE FROM pharmacy_branch_medicines`)),
      ).rejects.toThrow(/permission denied/);
    });
  });
});
