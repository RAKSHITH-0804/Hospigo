import type { PrismaClient } from '../../../generated/prisma';

/**
 * Test fixture for the stock tables (hospigo_test only): a hospital with a main and a second branch, one user,
 * one supplier and a few medicines with different pack structures. Made with the owner login.
 */
export type StockWorld = {
  tenant: string;
  main: string;
  second: string;
  userId: string;
  supplierId: string;
  medicines: {
    /** 10 tablets a strip, 10 strips a box */
    boxed: string;
    /** 15 tablets a strip, 7 strips a box */
    fifteen: string;
    /** 30 tablets a strip, no box level */
    thirty: string;
    /** a bottle: one unit per pack */
    bottle: string;
  };
};

let counter = 0;
const stamp = Date.now().toString(36);
export const uniq = (p: string): string => `${p}${stamp}${(counter += 1)}`;

export async function makeStockWorld(owner: PrismaClient, label: string): Promise<StockWorld> {
  const hospital = await owner.hospital.create({
    data: { code: `STK_${label}_${stamp}${(counter += 1)}`, name: `Stock ${label}`, isTest: true },
  });
  const tenant = hospital.id;
  const main = (
    await owner.branch.create({
      data: {
        tenantId: tenant,
        code: 'MAIN',
        name: 'Main',
        accessCode: uniq('stk-m-'),
        isMain: true,
      },
    })
  ).id;
  const second = (
    await owner.branch.create({
      data: { tenantId: tenant, code: 'SECOND', name: 'Second', accessCode: uniq('stk-s-') },
    })
  ).id;
  const userId = (
    await owner.user.create({
      data: {
        tenantId: tenant,
        code: 'PH1',
        email: `${uniq('pharm')}@example.test`,
        displayName: 'Stock Tester',
        passwordHash: 'x',
      },
    })
  ).id;
  const supplierId = (
    await owner.pharmacySupplier.create({
      data: { tenantId: tenant, code: 'SUP1', name: 'Test Supplier' },
    })
  ).id;
  const medicine = async (
    code: string,
    unitsPerPack: number,
    packsPerBox: number | null,
    unit = 'TABLET',
  ): Promise<string> =>
    (
      await owner.medicine.create({
        data: {
          tenantId: tenant,
          code,
          name: `Medicine ${code}`,
          unit,
          unitsPerPack,
          packsPerBox,
          canBeSoldLoose: unitsPerPack > 1,
        },
      })
    ).id;
  return {
    tenant,
    main,
    second,
    userId,
    supplierId,
    medicines: {
      boxed: await medicine('BOXED', 10, 10),
      fifteen: await medicine('FIFTEEN', 15, 7),
      thirty: await medicine('THIRTY', 30, null),
      bottle: await medicine('BOTTLE', 1, null, 'ML'),
    },
  };
}

/** A fresh medicine of any structure in an existing world. */
export async function addMedicine(
  owner: PrismaClient,
  world: StockWorld,
  unitsPerPack: number,
  packsPerBox: number | null,
): Promise<string> {
  return (
    await owner.medicine.create({
      data: {
        tenantId: world.tenant,
        code: uniq('MED'),
        name: 'Extra medicine',
        unit: 'TABLET',
        unitsPerPack,
        packsPerBox,
        canBeSoldLoose: unitsPerPack > 1,
      },
    })
  ).id;
}

/** ISO date n days after another ISO date. */
export function plusDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
