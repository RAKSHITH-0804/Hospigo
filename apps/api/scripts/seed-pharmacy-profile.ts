/**
 * npm run seed:pharmacy-profile -w @hospigo/api
 * Adds the dummy pharmacy business profile (and two drug licences) for every branch that runs the Pharmacy, in the
 * development database `hospigo` only. A branch that already has a profile is never changed. Never prints a secret.
 */
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma';
import { seedPharmacyProfiles } from '../src/database/showcase/showcase-pharmacy-profile';

loadEnv({ path: path.resolve(__dirname, '../../../.env') });

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL_OWNER;
  if (!url) throw new Error('DATABASE_URL_OWNER is required in .env');
  if (new URL(url).pathname.replace(/^\//, '') !== 'hospigo') {
    throw new Error('This seed runs only against the development database hospigo');
  }
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    if ((await prisma.hospital.count({ where: { isTest: true } })) > 0) {
      throw new Error('Refusing: this database holds test hospitals');
    }
    await seedPharmacyProfiles(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
