/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  RADIOLOGIST_PERMISSIONS,
  RADIOLOGY_ADMIN_PERMISSIONS,
  RADIOLOGY_COUNTER_PERMISSIONS,
  TECHNICIAN_PERMISSIONS,
} from '../../../api/src/modules/radiology-core/radiology-roles';
import { MODULE_NAV_BY_CODE, shellNavFromEnabledModules } from './modules';
import {
  hasRadiologyPermission,
  RADIOLOGY_PERMISSION,
  RADIOLOGY_PERMISSION_PREFIX,
} from './radiology-permissions';
import { activeRadiologyKey, radiologyNavFor } from './radiology-nav';

const ON = ['OPD', 'IPD', 'LAB', 'RADIOLOGY'].map((code) => ({ code, name: code }));
const keys = (permissions: readonly string[]) => radiologyNavFor(permissions).map((i) => i.key);

describe('Radiology permission codes of the web match the API catalog', () => {
  it('lists exactly the codes of the API seed file, all under the prefix', () => {
    const seed = readFileSync(
      join(__dirname, '../../../api/prisma/seeds/modules/radiology.ts'),
      'utf8',
    );
    const inSeed = [...seed.matchAll(/code: '(radiology\.[a-z.]+)'/g)].map((m) => m[1]).sort();
    expect(Object.values(RADIOLOGY_PERMISSION).sort()).toEqual(inSeed);
    for (const code of inSeed) expect(code!.startsWith(RADIOLOGY_PERMISSION_PREFIX)).toBe(true);
  });
});

describe('the Radiology sub-menu', () => {
  it('shows each role only the pages it can use: the technician and the radiologist the work list and the reports, the admin all; billing is on Investigations, not here', () => {
    // the technician uploads the report file, so the Reports page is theirs too (typing stays with the radiologist)
    expect(keys(TECHNICIAN_PERMISSIONS)).toEqual(['dashboard', 'worklist', 'reports']);
    expect(keys(RADIOLOGIST_PERMISSIONS)).toEqual(['dashboard', 'worklist', 'reports']);
    expect(keys(RADIOLOGY_COUNTER_PERMISSIONS)).toEqual(['dashboard']);
    expect(keys(RADIOLOGY_ADMIN_PERMISSIONS)).toEqual([
      'dashboard',
      'worklist',
      'reports',
      'totals',
    ]);
  });

  it('there is no Scans to bill or Scan bills page in the Radiology menu any more', () => {
    for (const role of [
      TECHNICIAN_PERMISSIONS,
      RADIOLOGIST_PERMISSIONS,
      RADIOLOGY_COUNTER_PERMISSIONS,
      RADIOLOGY_ADMIN_PERMISSIONS,
    ]) {
      expect(keys(role)).not.toContain('orders');
      expect(keys(role)).not.toContain('bills');
    }
  });

  it('the reception codes (orders, bills, status, report read) open no Radiology menu', () => {
    const reception = [
      RADIOLOGY_PERMISSION.ordersRead,
      RADIOLOGY_PERMISSION.billsCollect,
      RADIOLOGY_PERMISSION.billsRead,
      RADIOLOGY_PERMISSION.reportRead,
      RADIOLOGY_PERMISSION.statusRead,
    ];
    expect(keys(reception)).toEqual([]);
    expect(hasRadiologyPermission(reception)).toBe(false);
    const shell = shellNavFromEnabledModules(ON, ['opd.visits.read', ...reception]);
    expect(shell.map((i) => i.href)).not.toContain('/app/radiology');
  });

  it('only a person with radiology.reports.read sees the totals page', () => {
    for (const role of [
      TECHNICIAN_PERMISSIONS,
      RADIOLOGIST_PERMISSIONS,
      RADIOLOGY_COUNTER_PERMISSIONS,
    ]) {
      expect(keys(role)).not.toContain('totals');
    }
    expect(keys(RADIOLOGY_ADMIN_PERMISSIONS)).toContain('totals');
  });

  it('a doctor who only reads the reports of their own patients gets no Radiology menu at all', () => {
    expect(keys([RADIOLOGY_PERMISSION.reportRead])).toEqual([]);
    expect(hasRadiologyPermission([RADIOLOGY_PERMISSION.reportRead, 'opd.visits.read'])).toBe(
      false,
    );
    expect(hasRadiologyPermission([RADIOLOGY_PERMISSION.worklistRead])).toBe(true);
    const shell = shellNavFromEnabledModules(ON, [RADIOLOGY_PERMISSION.reportRead]);
    expect(shell.map((i) => i.href)).not.toContain('/app/radiology');
  });

  it('a technician never sees the totals, the counter never sees the work list or the reports', () => {
    expect(keys(TECHNICIAN_PERMISSIONS)).not.toContain('totals');
    expect(keys(RADIOLOGY_COUNTER_PERMISSIONS)).not.toContain('worklist');
    expect(keys(RADIOLOGY_COUNTER_PERMISSIONS)).not.toContain('reports');
  });

  it('shows nothing to a person with no Radiology permission', () => {
    expect(keys(['opd.visits.read'])).toEqual([]);
    expect(keys([])).toEqual([]);
  });

  it('marks exactly one item as the current page', () => {
    const items = radiologyNavFor(RADIOLOGY_ADMIN_PERMISSIONS);
    expect(activeRadiologyKey('/app/radiology', items)).toBe('dashboard');
    expect(activeRadiologyKey('/app/radiology/', items)).toBe('dashboard');
    expect(activeRadiologyKey('/app/radiology/worklist', items)).toBe('worklist');
    expect(activeRadiologyKey('/app/radiology/reports', items)).toBe('reports');
    expect(activeRadiologyKey('/app/radiology/totals', items)).toBe('totals');
    expect(activeRadiologyKey('/app/pharmacy', items)).toBeUndefined();
  });
});

describe('the Radiology entry of the main menu', () => {
  it('has its own page and the Radiology prefix; the Lab placeholder is gone from the menu', () => {
    expect(MODULE_NAV_BY_CODE.RADIOLOGY!.href).toBe('/app/radiology');
    expect(MODULE_NAV_BY_CODE.RADIOLOGY!.permissionPrefix).toBe(RADIOLOGY_PERMISSION_PREFIX);
    expect(MODULE_NAV_BY_CODE.LAB).toBeUndefined();
  });

  it('shows to a person with a Radiology permission and is hidden from everyone else', () => {
    const hrefs = (p: readonly string[]) => shellNavFromEnabledModules(ON, p).map((i) => i.href);
    expect(hrefs(RADIOLOGY_ADMIN_PERMISSIONS)).toContain('/app/radiology');
    expect(hrefs(['opd.visits.read'])).not.toContain('/app/radiology');
  });

  it('a technician (Radiology permissions only) sees Dashboard and Radiology: no IPD', () => {
    expect(shellNavFromEnabledModules(ON, TECHNICIAN_PERMISSIONS).map((i) => i.href)).toEqual([
      '/app',
      '/app/radiology',
    ]);
  });

  it('a hospital that has not switched Radiology on shows no Radiology entry', () => {
    const off = ON.filter((m) => m.code !== 'RADIOLOGY');
    expect(
      shellNavFromEnabledModules(off, RADIOLOGY_ADMIN_PERMISSIONS).map((i) => i.href),
    ).not.toContain('/app/radiology');
  });
});
