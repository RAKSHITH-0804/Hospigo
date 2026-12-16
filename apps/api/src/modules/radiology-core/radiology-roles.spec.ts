import { PERMISSIONS } from '../../../prisma/seeds/modules';
import {
  ADMIN_EXCLUDED_PERMISSION_CODES,
  SUPER_ADMIN_EXCLUDED_PERMISSION_CODES,
} from '../../database/system-roles';
import { ROLE_TEMPLATES } from '../staff/staff.config';
import {
  RADIOLOGIST_PERMISSIONS,
  RADIOLOGY_ADMIN_PERMISSIONS,
  RADIOLOGY_COUNTER_PERMISSIONS,
  RADIOLOGY_ROLE_TEMPLATES,
  TECHNICIAN_PERMISSIONS,
} from './radiology-roles';
import {
  RADIOLOGY_HOME_PERMISSIONS,
  RADIOLOGY_PERMISSION,
  RADIOLOGY_PERMISSION_PREFIX,
} from './radiology.config';

const catalog = new Set(PERMISSIONS.map((p) => p.code));
const radiologyCatalog = PERMISSIONS.map((p) => p.code).filter((c) =>
  c.startsWith(RADIOLOGY_PERMISSION_PREFIX),
);

/** Radiology R0: the permission catalog and the starting sets (no database). */
describe('Radiology permission catalog and starting sets', () => {
  it('has every code of RADIOLOGY_PERMISSION, once, each with a description, all under the radiology prefix', () => {
    expect([...radiologyCatalog].sort()).toEqual(Object.values(RADIOLOGY_PERMISSION).sort());
    expect(new Set(radiologyCatalog).size).toBe(radiologyCatalog.length);
    for (const code of radiologyCatalog) {
      expect(code).toMatch(/^radiology\.[a-z]+(\.[a-z]+)?$/);
    }
    for (const p of PERMISSIONS.filter((x) => x.code.startsWith(RADIOLOGY_PERMISSION_PREFIX))) {
      expect(p.description.trim().length).toBeGreaterThan(5);
    }
  });

  it('every code of every starting set and of the home route exists in the catalog', () => {
    for (const code of [
      ...TECHNICIAN_PERMISSIONS,
      ...RADIOLOGIST_PERMISSIONS,
      ...RADIOLOGY_COUNTER_PERMISSIONS,
      ...RADIOLOGY_ADMIN_PERMISSIONS,
      ...RADIOLOGY_HOME_PERMISSIONS,
    ]) {
      expect(catalog.has(code)).toBe(true);
    }
  });

  it('the starting sets hold only Radiology codes (no OPD, billing, patient or refund permission)', () => {
    for (const code of [
      ...TECHNICIAN_PERMISSIONS,
      ...RADIOLOGIST_PERMISSIONS,
      ...RADIOLOGY_COUNTER_PERMISSIONS,
      ...RADIOLOGY_ADMIN_PERMISSIONS,
    ]) {
      expect(code.startsWith(RADIOLOGY_PERMISSION_PREFIX)).toBe(true);
    }
  });

  it('only the Radiologist can replace a report; no other set holds report.replace', () => {
    expect(RADIOLOGIST_PERMISSIONS).toContain(RADIOLOGY_PERMISSION.reportReplace);
    for (const set of [
      TECHNICIAN_PERMISSIONS,
      RADIOLOGY_COUNTER_PERMISSIONS,
      RADIOLOGY_ADMIN_PERMISSIONS,
    ]) {
      expect(set).not.toContain(RADIOLOGY_PERMISSION.reportReplace);
    }
  });

  it('the Admin and the Super Admin receive every Radiology code automatically, EXCEPT report.replace', () => {
    const radiologyExcluded = (list: readonly string[]) =>
      list.filter((c) => c.startsWith(RADIOLOGY_PERMISSION_PREFIX));
    expect(radiologyExcluded(ADMIN_EXCLUDED_PERMISSION_CODES)).toEqual([
      RADIOLOGY_PERMISSION.reportReplace,
    ]);
    expect(radiologyExcluded(SUPER_ADMIN_EXCLUDED_PERMISSION_CODES)).toEqual([
      RADIOLOGY_PERMISSION.reportReplace,
    ]);
    // so the totals permission reaches both automatically
    expect(ADMIN_EXCLUDED_PERMISSION_CODES).not.toContain(RADIOLOGY_PERMISSION.reportsRead);
    expect(SUPER_ADMIN_EXCLUDED_PERMISSION_CODES).not.toContain(RADIOLOGY_PERMISSION.reportsRead);
  });

  it('sales and totals are admin-only: no technician, radiologist or counter set holds reports.read', () => {
    for (const set of [
      TECHNICIAN_PERMISSIONS,
      RADIOLOGIST_PERMISSIONS,
      RADIOLOGY_COUNTER_PERMISSIONS,
    ]) {
      expect(set).not.toContain(RADIOLOGY_PERMISSION.reportsRead);
    }
    expect(RADIOLOGY_ADMIN_PERMISSIONS).toContain(RADIOLOGY_PERMISSION.reportsRead);
  });

  it('the templates are registered in the role templates of the staff screen, with unique keys', () => {
    const keys = RADIOLOGY_ROLE_TEMPLATES.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(
      expect.arrayContaining(['RADIOLOGIST', 'RADIOLOGY_TECHNICIAN', 'RADIOLOGY_ADMIN']),
    );
    for (const t of RADIOLOGY_ROLE_TEMPLATES) {
      expect(ROLE_TEMPLATES.some((r) => r.key === t.key)).toBe(true);
    }
  });
});
