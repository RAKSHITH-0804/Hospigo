import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedTestDbName, testDbName, urlTargetsTestDb } from '../db/test-db-name.mjs';

test('the default and a suffixed name are allowed', () => {
  assert.equal(isAllowedTestDbName('hospigo_test'), true);
  assert.equal(isAllowedTestDbName('hospigo_test_dev2'), true);
  assert.equal(isAllowedTestDbName('hospigo_test_a1'), true);
});

test('the dev database and look-alikes are refused', () => {
  for (const name of [
    'hospigo',
    'hospigo_dev',
    'hospigo_testx',
    'hospigo_test_',
    'hospigo_test_A',
    'hospigo_test-x',
    'postgres',
    '',
    undefined,
  ]) {
    assert.equal(isAllowedTestDbName(name), false, String(name));
  }
});

test('with no variable the name is hospigo_test, exactly as before', () => {
  assert.equal(testDbName({}), 'hospigo_test');
  assert.equal(testDbName({ HOSPIGO_TEST_DB: '' }), 'hospigo_test');
});

test('a good variable is used, a bad one throws', () => {
  assert.equal(testDbName({ HOSPIGO_TEST_DB: 'hospigo_test_sam' }), 'hospigo_test_sam');
  for (const bad of ['hospigo', 'hospigo_dev', 'hospigo_testx', 'hospigo_test_']) {
    assert.throws(() => testDbName({ HOSPIGO_TEST_DB: bad }), /HOSPIGO_TEST_DB/);
  }
});

test('a URL is judged by its database name against this machine', () => {
  const url = (db) => `postgresql://u:p@127.0.0.1:5432/${db}`;
  assert.equal(urlTargetsTestDb(url('hospigo_test'), {}), true);
  assert.equal(urlTargetsTestDb(url('hospigo'), {}), false);
  assert.equal(urlTargetsTestDb(url('hospigo_test_sam'), {}), false);
  assert.equal(
    urlTargetsTestDb(url('hospigo_test_sam'), { HOSPIGO_TEST_DB: 'hospigo_test_sam' }),
    true,
  );
  assert.equal(
    urlTargetsTestDb(url('hospigo_test'), { HOSPIGO_TEST_DB: 'hospigo_test_sam' }),
    false,
  );
  assert.equal(urlTargetsTestDb('not a url', {}), false);
});
