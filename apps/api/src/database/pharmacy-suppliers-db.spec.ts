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

const TABLE = 'pharmacy_suppliers';

/**
 * Pharmacy P1-2, the database part: the supplier table, its defaults, its unique code, row level security
 * and who may do what (hospigo_test only; nothing here touches another database).
 */
describe('pharmacy supplier master: table, RLS and privileges (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(120_000);
  const owner = createOwnerPrisma();
  const stamp = Date.now();
  let app: Client;
  let ownerClient: Client;
  let A: { id: string; supplier: string };
  let B: { id: string; supplier: string };

  async function makeHospital(label: string) {
    const hospital = await owner.hospital.create({
      data: { code: `PSD_${label}_${stamp}`, name: `Supplier ${label}`, isTest: true },
    });
    const supplier = await owner.pharmacySupplier.create({
      data: { tenantId: hospital.id, code: `S_${label}`, name: `Supplier ${label}` },
    });
    return { id: hospital.id, supplier: supplier.id };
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
      await owner.pharmacySupplier.deleteMany({ where: { tenantId: h.id } });
      await owner.hospital.delete({ where: { id: h.id } });
    }
    await owner.$disconnect();
  });

  it('a new supplier is active, and only the code and the name are needed', async () => {
    const r = await ownerClient.query(
      `INSERT INTO pharmacy_suppliers (id, tenant_id, code, name, updated_at)
       VALUES ($1, $2, $3, 'Plain', now())
       RETURNING active, contact_person, phone, email, address, gstin, drug_licence_no`,
      [`new${stamp}`, A.id, `PLAIN_${stamp}`],
    );
    expect(r.rows[0]).toEqual({
      active: true,
      contact_person: null,
      phone: null,
      email: null,
      address: null,
      gstin: null,
      drug_licence_no: null,
    });
  });

  it('a code is unique per hospital, and the same code may exist in two hospitals', async () => {
    await expect(
      owner.pharmacySupplier.create({ data: { tenantId: A.id, code: 'S_A', name: 'Again' } }),
    ).rejects.toThrow();
    await owner.pharmacySupplier.create({
      data: { tenantId: B.id, code: `S_A`, name: 'Same code, other hospital' },
    });
  });

  it('GSTIN and drug licence are plain text: no format is checked yet', async () => {
    await ownerClient.query(
      `UPDATE pharmacy_suppliers SET gstin = 'not a gstin at all', drug_licence_no = '???' WHERE id = $1`,
      [A.supplier],
    );
    const r = await ownerClient.query(`SELECT gstin FROM pharmacy_suppliers WHERE id = $1`, [
      A.supplier,
    ]);
    expect(r.rows[0]).toEqual({ gstin: 'not a gstin at all' });
  });

  describe('row level security', () => {
    it('keeps row level security forced', async () => {
      const r = await ownerClient.query(
        `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = $1 AND relkind = 'r'`,
        [TABLE],
      );
      expect(r.rows).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);
    });

    it('hospital A sees none of hospital B, and an unset hospital sees nothing', async () => {
      const asA = await withTenant(
        app,
        A.id,
        async () =>
          (await app.query(`SELECT 1 FROM ${TABLE} WHERE tenant_id = $1`, [B.id])).rowCount,
      );
      const unset = await withTenant(
        app,
        null,
        async () => (await app.query(`SELECT 1 FROM ${TABLE}`)).rowCount,
      );
      expect({ asA, unset }).toEqual({ asA: 0, unset: 0 });
    });

    it('direct writes into another hospital are refused or change nothing', async () => {
      await expect(
        withTenant(app, A.id, () =>
          app.query(
            `INSERT INTO ${TABLE} (id, tenant_id, code, name, updated_at) VALUES ($1, $2, 'X', 'X', now())`,
            [`x${stamp}`, B.id],
          ),
        ),
      ).rejects.toThrow();
      const updated = await withTenant(
        app,
        A.id,
        async () =>
          (
            await app.query(`UPDATE ${TABLE} SET name = 'Hacked', active = false WHERE id = $1`, [
              B.supplier,
            ])
          ).rowCount,
      );
      expect(updated).toBe(0);
      const after = await ownerClient.query(`SELECT name, active FROM ${TABLE} WHERE id = $1`, [
        B.supplier,
      ]);
      expect(after.rows[0]).toEqual({ name: 'Supplier B', active: true });
      // moving a row to another hospital is refused too
      await expect(
        withTenant(app, A.id, () =>
          app.query(`UPDATE ${TABLE} SET tenant_id = $1 WHERE id = $2`, [B.id, A.supplier]),
        ),
      ).rejects.toThrow();
      // an unset hospital changes nothing
      const unset = await withTenant(
        app,
        null,
        async () => (await app.query(`UPDATE ${TABLE} SET active = false`)).rowCount,
      );
      expect(unset).toBe(0);
    });
  });

  describe('who may do what', () => {
    const priv = async (role: string, kind: string) =>
      (await ownerClient.query(`SELECT has_table_privilege($1, $2, $3) AS ok`, [role, TABLE, kind]))
        .rows[0].ok as boolean;

    it('the application login reads, adds and changes, and never deletes', async () => {
      expect(await priv('hospigo_app', 'SELECT')).toBe(true);
      expect(await priv('hospigo_app', 'INSERT')).toBe(true);
      expect(await priv('hospigo_app', 'UPDATE')).toBe(true);
      expect(await priv('hospigo_app', 'DELETE')).toBe(false);
      expect(await priv('hospigo_app', 'TRUNCATE')).toBe(false);
    });

    it('the owner login holds everything', async () => {
      for (const kind of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        expect({ kind, ok: await priv('hospigo_owner', kind) }).toEqual({ kind, ok: true });
      }
    });

    it('HQ, security and patient logins hold nothing', async () => {
      const roles = (
        await ownerClient.query(`SELECT rolname FROM pg_roles WHERE rolname = ANY($1)`, [
          ['hospigo_hq', 'hospigo_security', 'hospigo_patient'],
        ])
      ).rows.map((r) => r.rolname as string);
      expect(roles).toEqual(expect.arrayContaining(['hospigo_hq', 'hospigo_security']));
      for (const role of roles) {
        for (const kind of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
          expect({ role, kind, ok: await priv(role, kind) }).toEqual({ role, kind, ok: false });
        }
      }
    });

    it('a real HQ connection is refused', async () => {
      const hq = createPgClient('hq');
      await hq.connect();
      try {
        await expect(hq.query(`SELECT 1 FROM ${TABLE}`)).rejects.toThrow(/permission denied/);
      } finally {
        await hq.end();
      }
    });

    it('the application login cannot delete a supplier', async () => {
      await expect(withTenant(app, A.id, () => app.query(`DELETE FROM ${TABLE}`))).rejects.toThrow(
        /permission denied/,
      );
    });
  });
});
