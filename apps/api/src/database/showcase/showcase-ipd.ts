import type { PrismaClient } from '../../generated/prisma';

/**
 * Example wards and rooms for the development database only: 70 beds in the main branch of a showcase
 * hospital with the Inpatient module. Real hospitals type their own; the hospital starter creates none.
 * Running again changes nothing.
 */
const CATEGORIES = [
  { name: 'General', ratePaise: 120_000 },
  { name: 'Semi special', ratePaise: 200_000 },
  { name: 'Private', ratePaise: 350_000 },
  { name: 'Deluxe', ratePaise: 500_000 },
] as const;

type Gender = 'ANYONE' | 'MALE_ONLY' | 'FEMALE_ONLY';

const rooms = (prefix: string, count: number, category: string) =>
  Array.from({ length: count }, (_, i) => ({
    name: `${prefix}${i + 1}`,
    category,
    gender: 'ANYONE' as Gender,
    beds: 1,
  }));

const WARDS: { name: string; category: string; gender: Gender; beds: number }[] = [
  { name: 'Male general', category: 'General', gender: 'MALE_ONLY', beds: 20 },
  { name: 'Female general', category: 'General', gender: 'FEMALE_ONLY', beds: 20 },
  { name: 'Twin sharing', category: 'Semi special', gender: 'ANYONE', beds: 12 },
  ...rooms('P', 12, 'Private'),
  ...rooms('D', 6, 'Deluxe'),
];

export async function seedShowcaseInpatient(
  prisma: PrismaClient,
  args: { tenantId: string; branchId: string; createdBy: string; ratesFrom: Date },
): Promise<void> {
  const scope = { tenantId: args.tenantId, branchId: args.branchId };
  if ((await prisma.ipdRoomCategory.count({ where: scope })) > 0) {
    return;
  }
  const categoryIds = new Map<string, string>();
  for (const category of CATEGORIES) {
    const row = await prisma.ipdRoomCategory.create({ data: { ...scope, name: category.name } });
    categoryIds.set(category.name, row.id);
    await prisma.ipdRoomRate.create({
      data: {
        ...scope,
        categoryId: row.id,
        ratePaise: category.ratePaise,
        effectiveFrom: args.ratesFrom,
        createdBy: args.createdBy,
      },
    });
  }
  for (const ward of WARDS) {
    const row = await prisma.ipdWard.create({
      data: {
        ...scope,
        name: ward.name,
        gender: ward.gender,
        categoryId: categoryIds.get(ward.category)!,
      },
    });
    await prisma.ipdBed.createMany({
      data: Array.from({ length: ward.beds }, (_, i) => ({
        ...scope,
        wardId: row.id,
        bedNo: i + 1,
      })),
    });
  }
  await prisma.ipdDailyFeeRate.create({
    data: {
      ...scope,
      nursingPaise: 50_000,
      dutyDoctorPaise: 30_000,
      effectiveFrom: args.ratesFrom,
      createdBy: args.createdBy,
    },
  });
  await prisma.ipdSettings.create({
    data: {
      ...scope,
      nursingChargePaise: 50_000,
      dutyDoctorChargePaise: 30_000,
      depositIpdPaise: 500_000,
      depositSurgeryPaise: 2_000_000,
      billAlertPaise: 2_500_000,
    },
  });
}
