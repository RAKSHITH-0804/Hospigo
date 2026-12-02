import fs from 'node:fs';
import path from 'node:path';
import { assertRebuildUrlPair } from './rebuild-guards';
import {
  DEFAULT_TEST_DB,
  isAllowedTestDbName,
  TEST_DB_NAME_PATTERN,
  testDbName,
} from './test-db-name';

const url = (db: string) => `postgresql://u:p@127.0.0.1:5432/${db}`;

describe('test database name rule', () => {
  const saved = process.env.HOSPIGO_TEST_DB;
  afterEach(() => {
    if (saved === undefined) delete process.env.HOSPIGO_TEST_DB;
    else process.env.HOSPIGO_TEST_DB = saved;
  });

  it('allows hospigo_test and hospigo_test_<suffix>', () => {
    expect(isAllowedTestDbName('hospigo_test')).toBe(true);
    expect(isAllowedTestDbName('hospigo_test_sam1')).toBe(true);
  });

  it.each(['hospigo', 'hospigo_dev', 'hospigo_testx', 'hospigo_test_', 'hospigo_test_A', ''])(
    'refuses "%s"',
    (name) => {
      expect(isAllowedTestDbName(name)).toBe(false);
      expect(() => testDbName({ HOSPIGO_TEST_DB: name || 'x' })).toThrow(/HOSPIGO_TEST_DB/);
    },
  );

  it('with no variable the name is hospigo_test, as before', () => {
    expect(testDbName({})).toBe(DEFAULT_TEST_DB);
    expect(testDbName({ HOSPIGO_TEST_DB: '' })).toBe('hospigo_test');
  });

  it('the rebuild guard refuses other names even with the variable unset', () => {
    delete process.env.HOSPIGO_TEST_DB;
    for (const db of [
      'hospigo',
      'hospigo_dev',
      'hospigo_testx',
      'hospigo_test_',
      'hospigo_test_sam',
    ]) {
      expect(() => assertRebuildUrlPair(url(db), url(db))).toThrow(
        /must target database hospigo_test/,
      );
    }
    expect(() => assertRebuildUrlPair(url('hospigo_test'), url('hospigo_test'))).not.toThrow();
  });

  it('the rebuild guard follows the variable, but never lets a bad value through', () => {
    process.env.HOSPIGO_TEST_DB = 'hospigo_test_sam';
    expect(() =>
      assertRebuildUrlPair(url('hospigo_test_sam'), url('hospigo_test_sam')),
    ).not.toThrow();
    expect(() => assertRebuildUrlPair(url('hospigo_test'), url('hospigo_test'))).toThrow();
    process.env.HOSPIGO_TEST_DB = 'hospigo';
    expect(() => assertRebuildUrlPair(url('hospigo'), url('hospigo'))).toThrow(/HOSPIGO_TEST_DB/);
  });

  it('the script copy (scripts/db/test-db-name.mjs) has exactly the same pattern', () => {
    const file = path.resolve(__dirname, '../../../../scripts/db/test-db-name.mjs');
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toContain(`TEST_DB_NAME_PATTERN = ${TEST_DB_NAME_PATTERN.toString()};`);
  });
});
