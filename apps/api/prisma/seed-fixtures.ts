import 'dotenv/config';
import path from 'path';
import { config as loadEnv } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { assertFixtureDatabase } from '../src/config/fixture-seed-guard';
import { PrismaClient } from '../src/generated/prisma';
import { seedDevTenants } from './seeds/dev-tenants';
import { seedReferenceData } from './seeds/reference';

loadEnv({ path: path.resolve(__dirname, '../../../.env') });

/**
 * npm run prisma:seed-fixtures: the TEST fixtures (two clinics with fixed codes, logins and ids, fake
 * patients, an HQ Admin and an HQ Staff) that the Jest, Postman and browser tests depend on. It writes
 * to hospigo_test ONLY: the guard below refuses any other database BEFORE a connection is made.
 * Called by npm run e2e:fresh. Needs NODE_ENV=development and the SEED_* passwords from .env.
 */
async function main(): Promise<void> {
  const url = process.env.DATABASE_URL_OWNER || process.env.DATABASE_URL;
  assertFixtureDatabase(url);
  const adapter = new PrismaPg({ connectionString: url! });
  const prisma = new PrismaClient({ adapter });
  try {
    await seedReferenceData(prisma);
    await seedDevTenants(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
