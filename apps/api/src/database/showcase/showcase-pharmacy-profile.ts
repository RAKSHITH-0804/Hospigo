import type { PrismaClient } from '../../generated/prisma';

/**
 * Dummy business profiles for the pharmacy of every branch that has the Pharmacy switched on, so a bill can be made on
 * a fresh dev database without typing the profile by hand. The legal name comes from the hospital record (never written
 * in code). Safe to repeat: a branch that already has a profile is left exactly as it is (an admin may have edited it).
 * Development data only; the GSTINs are invented and the licence numbers are not real.
 */
const PLACES: ReadonlyArray<{
  city: string;
  pincode: string;
  street: string;
  area: string;
  gstin: string;
  phone: string;
}> = [
  {
    city: 'Hubballi',
    pincode: '580029',
    street: 'Plot 12, Gokul Road',
    area: 'Near Navanagar Bus Stop',
    gstin: '29AABCN4521K1Z7',
    phone: '08362345601',
  },
  {
    city: 'Dharwad',
    pincode: '580001',
    street: '5, Subhash Road',
    area: 'Opposite Court Circle',
    gstin: '29AABCN4521K2Z6',
    phone: '08362345602',
  },
];

const OLD_AREAS = ['Gokul Road', 'Subhash Road'];

export async function seedPharmacyProfiles(
  prisma: PrismaClient,
  log: (line: string) => void = console.log,
): Promise<void> {
  const subscriptions = await prisma.branchModule.findMany({
    where: { isActive: true, module: { code: 'PHARMACY' } },
    include: { branch: true, hospital: true },
    orderBy: [{ tenantId: 'asc' }, { createdAt: 'asc' }],
  });
  const seen = new Map<string, number>();
  for (const sub of subscriptions) {
    const position = seen.get(sub.tenantId) ?? 0;
    seen.set(sub.tenantId, position + 1);
    const label = `${sub.hospital.name} / ${sub.branch.name}`;
    const existing = await prisma.pharmacyBusinessProfile.findFirst({
      where: { tenantId: sub.tenantId, branchId: sub.branchId },
    });
    const place =
      PLACES[Math.min(sub.branch.isMain ? 0 : Math.max(position, 1), PLACES.length - 1)]!;
    if (existing) {
      // an earlier version of this seed wrote the area as the street name again ("12, Gokul Road" then "Gokul Road");
      // only that exact old value is corrected, so a profile an admin has edited is never touched
      if (existing.addressLine2 && OLD_AREAS.includes(existing.addressLine2)) {
        await prisma.pharmacyBusinessProfile.update({
          where: { id: existing.id },
          data: { addressLine1: place.street, addressLine2: place.area },
        });
        log(`${label}: profile address corrected`);
      } else {
        log(`${label}: profile already exists`);
      }
      continue;
    }
    const profile = await prisma.pharmacyBusinessProfile.create({
      data: {
        tenantId: sub.tenantId,
        branchId: sub.branchId,
        legalName: `${sub.hospital.name} Pharmacy`,
        addressLine1: place.street,
        addressLine2: place.area,
        city: place.city,
        state: 'Karnataka',
        pincode: place.pincode,
        phone: place.phone,
        gstin: place.gstin,
      },
    });
    await prisma.pharmacyDrugLicence.createMany({
      data: [
        {
          tenantId: sub.tenantId,
          profileId: profile.id,
          label: 'Retail drug licence',
          number: 'KA-HBL-20-1234',
        },
        {
          tenantId: sub.tenantId,
          profileId: profile.id,
          label: 'Wholesale drug licence',
          number: 'KA-HBL-21-5678',
        },
      ],
    });
    log(`${label}: profile created`);
  }
}
