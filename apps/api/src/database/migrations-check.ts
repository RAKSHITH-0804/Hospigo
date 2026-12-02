import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';

/** The command that brings a database up to date (never run automatically). */
export const MIGRATE_COMMAND = 'npm run prisma:migrate -w @hospigo/api';

export type MigrationsState = {
  /** ok: up to date. behind: migrations of the repo are missing in the database. unknown: could not be checked. */
  status: 'ok' | 'behind' | 'unknown';
  /** Migration folders of the repo that the database has not applied, oldest first. */
  missing: string[];
  /** Applied in the database but not in the repo (an older or other branch): reported, never blocks. */
  extra: string[];
  /**
   * Applied under the same name, but the migration.sql of the repo is no longer the file that was run
   * (a migration edited in place after it was applied). Counts as behind: the names match, the schema does not.
   */
  changed?: string[];
};

/** What Prisma stores for an applied migration. */
export type AppliedMigration = { name: string; checksum: string };

/** The checksum Prisma records: sha256 (hex) of the migration.sql file. */
export function migrationChecksum(sql: string | Buffer): string {
  return crypto.createHash('sha256').update(sql).digest('hex');
}

/** Names of applied migrations whose file in the repo has a different checksum. Pure: takes the files by name. */
export function changedMigrations(
  applied: readonly AppliedMigration[],
  checksumOnDisk: (name: string) => string | null,
): string[] {
  return applied
    .filter((row) => {
      const onDisk = checksumOnDisk(row.name);
      return onDisk !== null && onDisk !== row.checksum;
    })
    .map((row) => row.name)
    .sort();
}

/** Checksum of the migration.sql of a repo folder, or null when the folder is not in this code. */
export function diskChecksum(
  name: string,
  dir = path.resolve(__dirname, '../../prisma/migrations'),
): string | null {
  try {
    return migrationChecksum(fs.readFileSync(path.join(dir, name, 'migration.sql')));
  } catch {
    return null;
  }
}

/** Compares what the database applied with the migration folders of the repo. */
export function compareMigrations(
  applied: readonly string[],
  onDisk: readonly string[],
): MigrationsState {
  const have = new Set(applied);
  const want = new Set(onDisk);
  const missing = [...onDisk].filter((name) => !have.has(name)).sort();
  const extra = [...applied].filter((name) => !want.has(name)).sort();
  return { status: missing.length > 0 ? 'behind' : 'ok', missing, extra };
}

export const REBUILD_COMMAND = 'npm run dev:reset';

export const behindMessage = (
  missing: readonly string[],
  changed: readonly string[] = [],
): string =>
  [
    '',
    '!!! THE DATABASE IS BEHIND THE CODE !!!',
    ...(missing.length > 0
      ? [
          `Missing migrations (${missing.length}): ${missing.join(', ')}`,
          `Run this, then start again:  ${MIGRATE_COMMAND}`,
        ]
      : []),
    ...(changed.length > 0
      ? [
          `Migrations edited after they were applied (${changed.length}): ${changed.join(', ')}`,
          `Their tables, columns or grants may be missing. Rebuild the development database:  ${REBUILD_COMMAND}`,
        ]
      : []),
    '',
  ].join('\n');

/** The migration folders of the repo (apps/api/prisma/migrations), from source or from dist. */
export function migrationFolders(
  dir = path.resolve(__dirname, '../../prisma/migrations'),
): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** Needs the owner login (the application login cannot read the migrations table). */
export async function readAppliedMigrationRows(ownerUrl: string): Promise<AppliedMigration[]> {
  const client = new Client({ connectionString: ownerUrl, connectionTimeoutMillis: 3000 });
  await client.connect();
  try {
    const result = await client.query<{ migration_name: string; checksum: string }>(
      'SELECT migration_name, checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
    );
    return result.rows.map((row) => ({ name: row.migration_name, checksum: row.checksum }));
  } finally {
    await client.end();
  }
}

/** Names only (kept for callers that need nothing else). */
export async function readAppliedMigrations(ownerUrl: string): Promise<string[]> {
  return (await readAppliedMigrationRows(ownerUrl)).map((row) => row.name);
}

/** Never throws: when it cannot look (no owner URL, no table) the answer is "unknown". */
export async function checkMigrations(ownerUrl: string | undefined): Promise<MigrationsState> {
  if (!ownerUrl) {
    return { status: 'unknown', missing: [], extra: [], changed: [] };
  }
  try {
    const rows = await readAppliedMigrationRows(ownerUrl);
    const state = compareMigrations(
      rows.map((row) => row.name),
      migrationFolders(),
    );
    const changed = changedMigrations(rows, (name) => diskChecksum(name));
    return {
      ...state,
      status: state.missing.length + changed.length > 0 ? 'behind' : 'ok',
      changed,
    };
  } catch {
    return { status: 'unknown', missing: [], extra: [], changed: [] };
  }
}

let cached: { at: number; state: MigrationsState } | null = null;

/** For /health/details: checked at most every 30 seconds. */
export async function cachedMigrationsState(): Promise<MigrationsState> {
  if (cached && Date.now() - cached.at < 30_000) {
    return cached.state;
  }
  const state = await checkMigrations(process.env.DATABASE_URL_OWNER);
  cached = { at: Date.now(), state };
  return state;
}
