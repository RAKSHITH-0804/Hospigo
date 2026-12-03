import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma';
import { seedReferenceData } from './seeds/reference';

loadEnv({ path: path.resolve(__dirname, '../../../.env') });

/**
 * npm run prisma:seed: REFERENCE data only (modules, permission codes, upload types, role templates).
 * It creates no hospital, no person and no patient, in any database. Safe to run on every deploy.
 * Development data: npm run dev:reset. Test fixtures: npm run prisma:seed-fixtures (hospigo_test only).
 */
async function main(): Promise<void> {
  const url = process.env.DATABASE_URL_OWNER || process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL_OWNER (or DATABASE_URL) is required for seeding');
  }
  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({ adapter });

  try {
    await seedReferenceData(prisma);
    console.log(
      'Reference data is in place. No hospitals were created (development data: npm run dev:reset).',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
