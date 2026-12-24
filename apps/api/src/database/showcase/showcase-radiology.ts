import type { PrismaClient } from '../../generated/prisma';

/**
 * Radiology data for a showcase hospital that has the Radiology module on (development database only, made by
 * npm run dev:reset): the kinds of scan Indigo would switch on, the scans with prices (the chest and knee X-rays and the
 * abdomen ultrasound of the tests list are moved to Radiology; a CT and an MRI are added), the contrast and film items
 * of each branch with an opening count, and nothing else. No order, bill or report is invented. Safe to repeat.
 */
const MODALITIES = ['XRAY', 'USG', 'CT', 'MRI'] as const;

type ScanSpec = {
  code: string;
  name: string;
  modality: string;
  pricePaise: number;
  contrastPossible: boolean;
  preparationNote: string | null;
};

const SCANS: readonly ScanSpec[] = [
  {
    code: 'XRAYCH',
    name: 'X-ray chest PA view',
    modality: 'XRAY',
    pricePaise: 40_000,
    contrastPossible: false,
    preparationNote: null,
  },
  {
    code: 'XRAYKN',
    name: 'X-ray knee AP and lateral',
    modality: 'XRAY',
    pricePaise: 45_000,
    contrastPossible: false,
    preparationNote: null,
  },
  {
    code: 'USGAB',
    name: 'Ultrasound abdomen and pelvis',
    modality: 'USG',
    pricePaise: 90_000,
    contrastPossible: false,
    preparationNote: 'Drink water and do not pass urine for one hour before the scan.',
  },
  {
    code: 'CTHEAD',
    name: 'CT head plain',
    modality: 'CT',
    pricePaise: 250_000,
    contrastPossible: true,
    preparationNote: 'No food for four hours if contrast is planned.',
  },
  {
    code: 'MRIBRAIN',
    name: 'MRI brain',
    modality: 'MRI',
    pricePaise: 650_000,
    contrastPossible: true,
    preparationNote: 'Remove all metal. Tell the technician about any implant.',
  },
];

const CONSUMABLES = [
  {
    code: 'CON-IOH100',
    name: 'Iohexol contrast 100 ml',
    kind: 'CONTRAST',
    unit: 'bottle',
    low: 10,
    open: 40,
  },
  {
    code: 'CON-GAD15',
    name: 'Gadolinium contrast 15 ml',
    kind: 'CONTRAST',
    unit: 'vial',
    low: 6,
    open: 24,
  },
  { code: 'FILM-1417', name: 'Film 14 x 17 inch', kind: 'FILM', unit: 'sheet', low: 50, open: 200 },
  { code: 'FILM-1012', name: 'Film 10 x 12 inch', kind: 'FILM', unit: 'sheet', low: 50, open: 150 },
] as const;

const PRICE_FROM = new Date('2026-04-01T00:00:00.000Z');

export async function seedRadiologyShowcase(
  prisma: PrismaClient,
  input: {
    tenantId: string;
    branchIds: string[];
    /** A user of the hospital who "made" the prices and the opening counts. */
    userId: string;
  },
): Promise<void> {
  const { tenantId, branchIds, userId } = input;
  for (const modality of MODALITIES) {
    await prisma.radiologyHospitalModality.upsert({
      where: { tenantId_modality: { tenantId, modality } },
      create: { tenantId, modality, changedBy: 'showcase' },
      update: { isActive: true },
    });
  }
  for (const scan of SCANS) {
    const item = await prisma.chargeItem.upsert({
      where: { tenantId_code: { tenantId, code: scan.code } },
      create: {
        tenantId,
        code: scan.code,
        name: scan.name,
        kind: 'INVESTIGATION',
        category: 'RADIOLOGY',
        modality: scan.modality,
      },
      update: { name: scan.name, active: true, category: 'RADIOLOGY', modality: scan.modality },
    });
    await prisma.radiologyScanProfile.upsert({
      where: { tenantId_chargeItemId: { tenantId, chargeItemId: item.id } },
      create: {
        tenantId,
        chargeItemId: item.id,
        contrastPossible: scan.contrastPossible,
        preparationNote: scan.preparationNote,
      },
      update: {},
    });
    // the price history keeps the first price (an earlier price of the tests list is left as it is)
    await prisma.chargeItemPrice.upsert({
      where: {
        tenantId_chargeItemId_effectiveFrom: {
          tenantId,
          chargeItemId: item.id,
          effectiveFrom: PRICE_FROM,
        },
      },
      create: {
        tenantId,
        chargeItemId: item.id,
        amountPaise: scan.pricePaise,
        effectiveFrom: PRICE_FROM,
        createdBy: userId,
      },
      update: {},
    });
  }
  for (const branchId of branchIds) {
    for (const c of CONSUMABLES) {
      const exists = await prisma.radiologyConsumable.findUnique({
        where: { tenantId_branchId_code: { tenantId, branchId, code: c.code } },
        select: { id: true },
      });
      if (exists) {
        continue;
      }
      const row = await prisma.radiologyConsumable.create({
        data: {
          tenantId,
          branchId,
          code: c.code,
          name: c.name,
          kind: c.kind,
          unit: c.unit,
          lowStockLevel: c.low,
          onHand: c.open,
        },
      });
      await prisma.radiologyConsumableMove.create({
        data: {
          tenantId,
          branchId,
          consumableId: row.id,
          moveType: 'OPENING',
          delta: c.open,
          balanceAfter: c.open,
          createdBy: userId,
        },
      });
    }
  }
}
