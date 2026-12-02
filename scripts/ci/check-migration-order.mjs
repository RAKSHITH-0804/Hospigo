/**
 * Migration-order check (CI, pull requests only).
 *
 * A migration folder starts with a 14-digit timestamp (20261202090000_name). Prisma applies folders in
 * name order, so a NEW folder that is older than a migration already on the base branch would run in the
 * wrong place (or be skipped on a database that is already ahead). Two new folders with the same
 * timestamp have no defined order. This check fails in both cases.
 *
 * Usage: node scripts/ci/check-migration-order.mjs origin/develop
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const MIGRATIONS_DIR = 'apps/api/prisma/migrations';
const FOLDER = /^(\d{14})_[a-z0-9_]+$/;

/** The timestamp of a migration folder name, or null when the name does not follow the rule. */
export function timestampOf(name) {
  const m = FOLDER.exec(name);
  return m ? m[1] : null;
}

/**
 * Pure check. baseNames: folders on the base branch. headNames: folders in this branch.
 * Returns { ok, problems[] }; each problem is one plain sentence.
 */
export function checkMigrationOrder(baseNames, headNames) {
  const problems = [];
  const base = new Set(baseNames);
  const added = [...new Set(headNames)].filter((n) => !base.has(n)).sort();
  const baseStamps = baseNames.map(timestampOf).filter(Boolean).sort();
  const newest = baseStamps.length ? baseStamps[baseStamps.length - 1] : null;

  const seen = new Map();
  for (const name of added) {
    const stamp = timestampOf(name);
    if (!stamp) {
      problems.push(
        `${name}: the name must start with a 14-digit timestamp, then _lower_case_words.`,
      );
      continue;
    }
    if (newest && stamp <= newest) {
      problems.push(
        `${name}: its timestamp ${stamp} is not newer than the newest migration on the base branch (${newest}). Rename the folder with a newer timestamp (rebase first).`,
      );
    }
    if (seen.has(stamp)) {
      problems.push(
        `${name}: the same timestamp ${stamp} as ${seen.get(stamp)}. Give each new migration its own timestamp.`,
      );
    } else {
      seen.set(stamp, name);
    }
  }
  return { ok: problems.length === 0, problems, added };
}

/** Thin git wrapper: folder names of the migrations directory at a git ref. */
export function foldersAt(ref, run = execFileSync) {
  const out = run('git', ['ls-tree', '-d', '--name-only', `${ref}:${MIGRATIONS_DIR}`], {
    encoding: 'utf8',
  });
  return out
    .split('\n')
    .map((l) => l.trim().split('/').pop())
    .filter(Boolean);
}

function main() {
  const baseRef = process.argv[2];
  if (!baseRef) {
    console.error(
      'Usage: node scripts/ci/check-migration-order.mjs <base-ref, for example origin/develop>',
    );
    process.exit(2);
  }
  const result = checkMigrationOrder(foldersAt(baseRef), foldersAt('HEAD'));
  if (result.ok) {
    console.log(`Migration order OK (${result.added.length} new migration folder(s)).`);
    return;
  }
  console.error('Migration order check FAILED:');
  for (const p of result.problems) console.error(` - ${p}`);
  process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
