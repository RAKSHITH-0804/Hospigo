import test from 'node:test';
import assert from 'node:assert/strict';
import { checkMigrationOrder, foldersAt, timestampOf } from './check-migration-order.mjs';

const base = ['20261129099000_hq_superadmin_reset', '20261202090000_tests_receipt_doc_type'];

test('no new folder is fine', () => {
  assert.equal(checkMigrationOrder(base, base).ok, true);
});

test('a newer new folder is fine', () => {
  const r = checkMigrationOrder(base, [...base, '20261203090000_charge_item_category']);
  assert.equal(r.ok, true);
  assert.deepEqual(r.added, ['20261203090000_charge_item_category']);
});

test('a new folder older than the newest on the base fails', () => {
  const r = checkMigrationOrder(base, [...base, '20261201090000_late']);
  assert.equal(r.ok, false);
  assert.match(r.problems[0], /not newer than the newest/);
});

test('a new folder with the same timestamp as the newest on the base fails', () => {
  const r = checkMigrationOrder(base, [...base, '20261202090000_other']);
  assert.equal(r.ok, false);
});

test('two new folders with the same timestamp fail', () => {
  const r = checkMigrationOrder(base, [...base, '20261203090000_a', '20261203090000_b']);
  assert.equal(r.ok, false);
  assert.match(r.problems.join(' '), /same timestamp/);
});

test('a badly named folder fails', () => {
  const r = checkMigrationOrder(base, [...base, 'new_migration']);
  assert.equal(r.ok, false);
  assert.match(r.problems[0], /14-digit timestamp/);
});

test('an empty base accepts any well-named folders', () => {
  assert.equal(checkMigrationOrder([], ['20261104140000_init_rls']).ok, true);
});

test('timestampOf reads only well-named folders', () => {
  assert.equal(timestampOf('20261202090000_tests_receipt_doc_type'), '20261202090000');
  assert.equal(timestampOf('migration_lock.toml'), null);
});

test('foldersAt reads the folder names from git output', () => {
  const run = (cmd, args) => {
    assert.equal(cmd, 'git');
    assert.deepEqual(args.slice(0, 3), ['ls-tree', '-d', '--name-only']);
    return 'apps/api/prisma/migrations/20261202090000_x\n20261203090000_y\n';
  };
  assert.deepEqual(foldersAt('origin/develop', run), ['20261202090000_x', '20261203090000_y']);
});
