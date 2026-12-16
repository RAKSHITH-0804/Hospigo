import 'reflect-metadata';
import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { seedReferenceData } from '../../../prisma/seeds/reference';
import { FakeClock } from '../../common/clock';
import { assertTestDatabaseEnv, createOwnerPrisma, requireTestDatabaseUrl } from '../db-test.util';
import { bootApp, prepareTestEnv } from '../hospital-test-kit';
import { setupShowcaseHospital } from './showcase';
import { SHOWCASE_HOSPITALS } from './showcase-data';
import { seedShowcaseStock } from './showcase-stock';

loadEnv({ path: path.resolve(__dirname, '../../../../../.env') });
prepareTestEnv(); // the app booted by the stock test must talk to hospigo_test, never to hospigo
assertTestDatabaseEnv(); // and this spec refuses to run at all if any URL is not the test database

/**
 * What npm run dev:reset sets up for each showcase hospital, run here on the TEST database (never the
 * development database): the modules, the named Pharmacy people with their role templates, the suppliers
 * and the medicine master fields. The hospitals are marked as test hospitals at the end so the next
 * rebuild of hospigo_test accepts them.
 */
describe('showcase hospital setup (hospigo_test)', () => {
  requireTestDatabaseUrl();
  jest.setTimeout(180_000);
  const owner = createOwnerPrisma();
  const original = { ...process.env };
  const tenants: Record<string, string> = {};
  const setups: Awaited<ReturnType<typeof setupShowcaseHospital>>[] = [];

  beforeAll(async () => {
    process.env.SEED_SUPERADMIN_PASSWORD = 'Showcase-super-1!';
    process.env.SEED_BRANCH_ADMIN_PASSWORD = 'Showcase-admin-1!';
    process.env.SEED_STAFF_PASSWORD = 'Showcase-staff-1!';
    await seedReferenceData(owner);
    for (const hospital of SHOWCASE_HOSPITALS) {
      const setup = await setupShowcaseHospital(owner, hospital);
      tenants[hospital.code] = setup.tenantId;
      setups.push(setup);
    }
  });

  afterAll(async () => {
    await owner.hospital.updateMany({
      where: { code: { in: SHOWCASE_HOSPITALS.map((h) => h.code) } },
      data: { isTest: true },
    });
    await owner.$disconnect();
    process.env = original;
  });

  it('switches on exactly the modules each hospital is described with, in every branch', async () => {
    for (const hospital of SHOWCASE_HOSPITALS) {
      const subs = await owner.hospitalModuleSubscription.findMany({
        where: { tenantId: tenants[hospital.code]!, isActive: true },
        select: { module: { select: { code: true } } },
      });
      expect(subs.map((s) => s.module.code).sort()).toEqual([...hospital.moduleCodes].sort());
      const branches = await owner.branch.count({ where: { tenantId: tenants[hospital.code]! } });
      const branchModules = await owner.branchModule.count({
        where: { tenantId: tenants[hospital.code]!, enabledByIndigo: true, isActive: true },
      });
      expect(branchModules).toBe(branches * hospital.moduleCodes.length);
    }
  });

  it('Nandavana has the named Pharmacist (main branch) and PharmacyAdmin (every branch) with the right permissions', async () => {
    const tenantId = tenants.NANDAVANA!;
    const people = await owner.user.findMany({
      where: { tenantId, displayName: { in: ['Lakshmi Prabhu', 'Mahesh Shetty'] } },
      include: {
        roleAssignments: {
          include: {
            role: { include: { permissions: { include: { permission: true } } } },
            branches: true,
          },
        },
      },
      orderBy: { displayName: 'asc' },
    });
    expect(people.map((p) => [p.displayName, p.email])).toEqual([
      ['Lakshmi Prabhu', 'lakshmi.prabhu@nandavana.example.org'],
      ['Mahesh Shetty', 'mahesh.shetty@nandavana.example.org'],
    ]);
    const [lakshmi, mahesh] = people;
    const codesOf = (p: (typeof people)[number]) =>
      p.roleAssignments.flatMap((a) => a.role.permissions.map((rp) => rp.permission.code));
    expect(lakshmi!.roleAssignments.map((a) => a.role.code)).toEqual(['PHARMACIST']);
    expect(mahesh!.roleAssignments.map((a) => a.role.code)).toEqual(['PHARMACY_ADMIN']);
    expect(codesOf(lakshmi!)).toEqual(
      expect.arrayContaining(['pharmacy.masters.read', 'pharmacy.stock.read']),
    );
    expect(codesOf(lakshmi!)).not.toContain('pharmacy.masters.write');
    expect(codesOf(mahesh!)).toEqual(
      expect.arrayContaining(['pharmacy.masters.read', 'pharmacy.masters.write']),
    );
    // no OPD permission at all: a Pharmacy person
    expect(
      [...codesOf(lakshmi!), ...codesOf(mahesh!)].filter((c) => !c.startsWith('pharmacy.')),
    ).toEqual([]);
    expect(lakshmi!.roleAssignments[0]!.branches).toHaveLength(1);
    expect(mahesh!.roleAssignments[0]!.branches).toHaveLength(2);
  });

  it('Nandavana, which has Radiology, has the named Radiology people from the role templates, the scans with prices and the contrast and film of every branch', async () => {
    const tenantId = tenants.NANDAVANA!;
    const people = await owner.user.findMany({
      where: {
        tenantId,
        displayName: {
          in: ['Dr. Anand Joshi', 'Ganesh Hiremath', 'Pooja Patil', 'Swati Kulkarni'],
        },
      },
      include: { roleAssignments: { include: { role: true, branches: true } } },
      orderBy: { displayName: 'asc' },
    });
    expect(people.map((p) => [p.displayName, p.email, p.roleAssignments[0]!.role.code])).toEqual([
      ['Dr. Anand Joshi', 'anand.joshi@nandavana.example.org', 'RADIOLOGIST'],
      ['Ganesh Hiremath', 'ganesh.hiremath@nandavana.example.org', 'RADIOLOGY_TECHNICIAN'],
      ['Pooja Patil', 'pooja.patil@nandavana.example.org', 'RADIOLOGY_COUNTER'],
      ['Swati Kulkarni', 'swati.kulkarni@nandavana.example.org', 'RADIOLOGY_ADMIN'],
    ]);
    // the Radiology Admin works in every branch, the others in the main branch
    const byName = Object.fromEntries(people.map((p) => [p.displayName, p]));
    expect(byName['Swati Kulkarni']!.roleAssignments[0]!.branches).toHaveLength(2);
    expect(byName['Ganesh Hiremath']!.roleAssignments[0]!.branches).toHaveLength(1);
    // Indigo's kinds of scan, the scans (priced, in Radiology) and the contrast and film of each branch
    const kinds = await owner.radiologyHospitalModality.findMany({
      where: { tenantId, isActive: true },
      select: { modality: true },
    });
    expect(kinds.map((k) => k.modality).sort()).toEqual(['CT', 'MRI', 'USG', 'XRAY']);
    const scans = await owner.chargeItem.findMany({
      where: { tenantId, category: 'RADIOLOGY' },
      include: { prices: true, radiologyProfile: true },
    });
    expect(scans.map((s) => s.code).sort()).toEqual([
      'CTHEAD',
      'MRIBRAIN',
      'USGAB',
      'XRAYCH',
      'XRAYKN',
    ]);
    for (const scan of scans) {
      expect(scan.prices.length).toBeGreaterThan(0);
      expect(scan.radiologyProfile).not.toBeNull();
    }
    const branches = await owner.branch.count({ where: { tenantId } });
    const items = await owner.radiologyConsumable.count({ where: { tenantId } });
    expect(items).toBe(branches * 4);
    // nothing in dev data may call itself a demo, test, mock, seed or sample
    const words = /\b(demo|test|mock|seed|sample|north|south)\b/i;
    for (const scan of scans) expect(words.test(scan.name)).toBe(false);
    for (const p of people) expect(words.test(p.displayName)).toBe(false);
    const consumables = await owner.radiologyConsumable.findMany({ where: { tenantId } });
    for (const c of consumables) expect(words.test(c.name)).toBe(false);
  });

  it('Sagarika, which has no Radiology, has no Radiology people, scans or stock', async () => {
    const tenantId = tenants.SAGARIKA!;
    expect(await owner.radiologyConsumable.count({ where: { tenantId } })).toBe(0);
    expect(await owner.radiologyHospitalModality.count({ where: { tenantId } })).toBe(0);
    expect(await owner.chargeItem.count({ where: { tenantId, category: 'RADIOLOGY' } })).toBe(0);
    expect(
      await owner.roleAssignment.count({
        where: { tenantId, role: { code: { startsWith: 'RADIOLOG' } } },
      }),
    ).toBe(0);
  });

  it('Sagarika, which has no Pharmacy, has no Pharmacy people and no suppliers', async () => {
    const tenantId = tenants.SAGARIKA!;
    expect(await owner.pharmacySupplier.count({ where: { tenantId } })).toBe(0);
    const pharmacyAssignments = await owner.roleAssignment.count({
      where: { tenantId, role: { code: { in: ['PHARMACIST', 'PHARMACY_ADMIN'] } } },
    });
    expect(pharmacyAssignments).toBe(0);
  });

  it('Nandavana has its suppliers, complete, and a second run changes nothing', async () => {
    const tenantId = tenants.NANDAVANA!;
    const before = await owner.pharmacySupplier.findMany({
      where: { tenantId },
      orderBy: { code: 'asc' },
    });
    expect(before).toHaveLength(5);
    expect(before[0]).toMatchObject({
      code: 'SUP001',
      name: 'Sahyadri Medical Distributors',
      contactPerson: 'Ganesh Hebbar',
      active: true,
    });
    for (const s of before) {
      expect(s.phone && s.email && s.address && s.gstin && s.drugLicenceNo).toBeTruthy();
    }
    await setupShowcaseHospital(
      owner,
      SHOWCASE_HOSPITALS.find((h) => h.code === 'NANDAVANA')!,
    );
    const after = await owner.pharmacySupplier.findMany({
      where: { tenantId },
      orderBy: { code: 'asc' },
    });
    expect(after.map((s) => s.id)).toEqual(before.map((s) => s.id));
    expect(await owner.user.count({ where: { tenantId, displayName: 'Lakshmi Prabhu' } })).toBe(1);
  });

  it('the medicines carry the master fields, in both hospitals', async () => {
    for (const tenantId of Object.values(tenants)) {
      const rows = await owner.medicine.findMany({ where: { tenantId } });
      expect(rows.length).toBeGreaterThanOrEqual(30);
      for (const m of rows) {
        expect(m.unit).toBeTruthy();
        expect(m.manufacturer).toBeTruthy();
        expect(m.unitsPerPack).toBeGreaterThanOrEqual(1);
        expect(m.reorderLevel).toBeGreaterThan(0);
      }
      const paracetamol = rows.find((m) => m.code === 'PARA500')!;
      expect(paracetamol).toMatchObject({
        strength: '500 mg',
        unit: 'TABLET',
        unitsPerPack: 10,
        schedule: 'NONE',
      });
      expect(rows.find((m) => m.code === 'AZI500')!.schedule).toBe('H');
    }
  });
  it('the showcase stock is made through the real route: a believable shelf, and a second run adds nothing', async () => {
    const { app, tokens } = await bootApp(new FakeClock(new Date()));
    try {
      await seedShowcaseStock(app, tokens, owner, setups);
      const tenantId = tenants.NANDAVANA!;
      const receipts = await owner.pharmacyGoodsReceipt.count({ where: { tenantId } });
      expect(receipts).toBe(8);
      const batches = await owner.pharmacyStockBatch.findMany({ where: { tenantId } });
      const medicines = await owner.medicine.count({ where: { tenantId, active: true } });
      expect(batches.length).toBe(medicines); // every medicine has one batch
      expect(batches.every((b) => b.quantityOnHand > 0)).toBe(true);
      expect(batches.some((b) => b.quantityOnHand < 40)).toBe(true); // some are low
      // the other hospital has no Pharmacy, so no stock
      expect(
        await owner.pharmacyGoodsReceipt.count({ where: { tenantId: tenants.SAGARIKA! } }),
      ).toBe(0);
      await seedShowcaseStock(app, tokens, owner, setups);
      expect(await owner.pharmacyGoodsReceipt.count({ where: { tenantId } })).toBe(8);
    } finally {
      await app.close();
    }
  });
});
