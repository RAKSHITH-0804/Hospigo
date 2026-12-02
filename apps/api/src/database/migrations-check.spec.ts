import {
  behindMessage,
  changedMigrations,
  compareMigrations,
  diskChecksum,
  migrationChecksum,
  MIGRATE_COMMAND,
  migrationFolders,
} from './migrations-check';

describe('migrations check', () => {
  it('up to date: every folder of the repo is applied', () => {
    expect(compareMigrations(['a', 'b'], ['a', 'b'])).toEqual({
      status: 'ok',
      missing: [],
      extra: [],
    });
  });

  it('behind: names the missing migrations, oldest first', () => {
    const state = compareMigrations(['a'], ['a', 'c', 'b']);
    expect(state.status).toBe('behind');
    expect(state.missing).toEqual(['b', 'c']);
  });

  it('an unknown extra migration in the database is reported but does not count as behind', () => {
    const state = compareMigrations(['a', 'z'], ['a']);
    expect(state).toEqual({ status: 'ok', missing: [], extra: ['z'] });
  });

  it('the message names the missing migrations and the exact command', () => {
    const text = behindMessage(['20261129095000_x']);
    expect(text).toContain('20261129095000_x');
    expect(text).toContain(MIGRATE_COMMAND);
    expect(MIGRATE_COMMAND).toBe('npm run prisma:migrate -w @hospigo/api');
  });

  it('reads the real migration folders of the repo', () => {
    const folders = migrationFolders();
    expect(folders.length).toBeGreaterThan(10);
    expect(folders).toContain('20261129095000_print_library_terminology');
  });

  it('a migration edited after it was applied counts as behind: same name, different file', () => {
    const onDisk = migrationChecksum('CREATE TABLE a (); GRANT UPDATE ON a TO app;');
    const applied = [
      { name: '20261129095000_x', checksum: migrationChecksum('CREATE TABLE a ();') },
      { name: '20261129096000_y', checksum: onDisk },
    ];
    const changed = changedMigrations(applied, (name) =>
      name === '20261129095000_x' ? onDisk : name === '20261129096000_y' ? onDisk : null,
    );
    expect(changed).toEqual(['20261129095000_x']);
    // a migration of another branch (not in this code) is not "changed"
    expect(changedMigrations(applied, () => null)).toEqual([]);
    const text = behindMessage([], changed);
    expect(text).toContain('edited after they were applied');
    expect(text).toContain('npm run dev:reset');
    expect(diskChecksum('20261129095000_print_library_terminology')).toMatch(/^[0-9a-f]{64}$/);
  });
});
