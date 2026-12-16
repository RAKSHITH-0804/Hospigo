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
    // (and radiology.orders.create: raising a scan order at the reception is a reception task, like making a visit)
    const never = [RADIOLOGY_PERMISSION.reportReplace, RADIOLOGY_PERMISSION.ordersCreate].sort();
    expect(radiologyExcluded(ADMIN_EXCLUDED_PERMISSION_CODES).sort()).toEqual(never);
    expect(radiologyExcluded(SUPER_ADMIN_EXCLUDED_PERMISSION_CODES).sort()).toEqual(never);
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

  it('the Technician handles the report file (read, first upload, new version, send) but cannot type a report', () => {
    for (const code of [
      RADIOLOGY_PERMISSION.reportRead,
      RADIOLOGY_PERMISSION.reportUpload,
      RADIOLOGY_PERMISSION.reportVersion,
      RADIOLOGY_PERMISSION.reportShare,
      RADIOLOGY_PERMISSION.worklistRead,
      RADIOLOGY_PERMISSION.scanPerform,
    ]) {
      expect(TECHNICIAN_PERMISSIONS).toContain(code);
    }
    expect(TECHNICIAN_PERMISSIONS).not.toContain(RADIOLOGY_PERMISSION.reportReplace);
    expect(TECHNICIAN_PERMISSIONS).not.toContain(RADIOLOGY_PERMISSION.reportsRead);
  });

  it('the Radiologist holds every Technician right as well, and types the report', () => {
    for (const code of TECHNICIAN_PERMISSIONS) {
      expect(RADIOLOGIST_PERMISSIONS).toContain(code);
    }
    expect(RADIOLOGIST_PERMISSIONS).toContain(RADIOLOGY_PERMISSION.reportReplace);
  });

  it('the Receptionist starting set carries the reception Radiology codes and nothing else of Radiology', () => {
    const reception = ROLE_TEMPLATES.find((t) => t.key === 'RECEPTIONIST')!;
    const held = reception.permissions.filter((c) => c.startsWith(RADIOLOGY_PERMISSION_PREFIX));
    expect([...held].sort()).toEqual(
      [
        RADIOLOGY_PERMISSION.ordersRead,
        RADIOLOGY_PERMISSION.ordersCreate,
        RADIOLOGY_PERMISSION.billsCollect,
        RADIOLOGY_PERMISSION.billsRead,
        RADIOLOGY_PERMISSION.reportRead,
        RADIOLOGY_PERMISSION.statusRead,
      ].sort(),
    );
    for (const code of held) {
      expect(catalog.has(code)).toBe(true);
    }
  });

  it('the Radiology Counter stays a starting set for big hospitals (bills scans only), with no OPD code', () => {
    const counter = RADIOLOGY_ROLE_TEMPLATES.find((t) => t.key === 'RADIOLOGY_COUNTER')!;
    expect(counter.permissions).toContain(RADIOLOGY_PERMISSION.billsCollect);
    expect(counter.permissions.some((c) => c.startsWith('opd.'))).toBe(false);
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
