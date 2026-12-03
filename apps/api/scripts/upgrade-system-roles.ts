/**
 * Give existing hospitals the permission codes added to the catalog after they were set up.
 *
 *   npm run roles:upgrade -w @hospigo/api                       (dry run: prints, changes nothing)
 *   npm run roles:upgrade -w @hospigo/api -- --apply            (adds the missing codes)
 *   npm run roles:upgrade -w @hospigo/api -- --hospital CODE    (one hospital only)
 *
 * Run it with the owner login AFTER the reference seed (prisma:seed), on every deploy that adds
 * permission codes. Only the Super Admin and Admin system roles are touched, codes are only added,
 * never removed, and custom roles are never read. Safe to run twice. Never prints a password or a URL.
 * Guide: docs/guides/new-hospital-runbook.md (section 5)
 */
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma';
import { UpgradeError, upgradeSystemRoles } from '../src/database/upgrade-system-roles';

loadEnv({ path: path.resolve(__dirname, '../../../.env') });

const HELP = `Usage: roles:upgrade [--apply] [--hospital CODE]

  (no flag)          dry run: print, per hospital, the permission codes that would be added
  --apply            add the missing codes (Super Admin and Admin system roles only)
  --hospital CODE    limit the run to one hospital
`;

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP);
    return;
  }
  let apply = false;
  let hospitalCode: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--apply') {
      apply = true;
    } else if (arg === '--hospital') {
      hospitalCode = argv[i + 1];
      if (!hospitalCode) throw new UpgradeError('--hospital needs a code');
      i += 1;
    } else {
      throw new UpgradeError(`Unknown option: ${arg}`);
    }
  }
  const url = process.env.DATABASE_URL_OWNER || process.env.DATABASE_URL;
  if (!url) {
    throw new UpgradeError('DATABASE_URL_OWNER is not set in .env');
  }
  // Show WHICH database is used (the name only, never the address or the password).
  const databaseName = new URL(url).pathname.replace(/^\//, '');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    console.log(
      `${apply ? 'APPLYING' : 'DRY RUN (nothing is changed)'} on database ${databaseName}`,
    );
    const report = await upgradeSystemRoles(prisma, { apply, hospitalCode });
    let total = 0;
    for (const h of report.hospitals) {
      console.log(`Hospital ${h.hospitalCode} (${h.hospitalName})`);
      for (const r of h.roles) {
        total += r.missing.length;
        const verb = apply ? 'added' : 'would add';
        console.log(
          r.missing.length === 0
            ? `  ${r.roleCode}: nothing to add`
            : `  ${r.roleCode}: ${verb} ${r.missing.length}: ${r.missing.join(', ')}`,
        );
      }
      for (const w of h.warnings) console.log(`  WARNING: ${w}`);
    }
    console.log(
      total === 0
        ? 'Nothing to do: every hospital already has its codes.'
        : apply
          ? `Done: ${total} permission(s) added.`
          : `Dry run finished: ${total} permission(s) would be added. Run again with --apply.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(error instanceof UpgradeError ? 2 : 1);
});
