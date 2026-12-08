/**
 * @jest-environment node
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROLE_TEMPLATES } from '../../../../api/src/modules/staff/staff.config';
import { MODULE_NAV_BY_CODE, shellNavFromEnabledModules } from './index';

/**
 * Rule: a sidebar module entry shows only when the module is on for the branch AND the person
 * holds at least one permission that belongs to the module (the prefix is in the module's config).
 */
const ALL_ON = ['OPD', 'IPD', 'PHARMACY', 'LAB', 'RADIOLOGY', 'ONLINE_BOOKING'].map((code) => ({
  code,
  name: code,
}));
const hrefs = (permissions?: readonly string[]) =>
  shellNavFromEnabledModules(ALL_ON, permissions).map((i) => i.href);

const template = (key: string): readonly string[] =>
  ROLE_TEMPLATES.find((t) => t.key === key)!.permissions;

/** Representative sets of the two system roles (they receive every code except a short list). */
const SUPER_ADMIN = [
  'opd.queue.read',
  'opd.billing.read',
  'opd.reports.read',
  'pharmacy.stock.read',
];
const ADMIN = ['opd.visits.read', 'opd.refunds.approve', 'user.read', 'pharmacy.stock.read'];

const SHARED = ['/app', '/app/ipd', '/app/lab', '/app/billing'];
const SHARED_WITH_OPD = ['/app', '/app/opd', '/app/ipd', '/app/lab', '/app/billing'];

describe('sidebar module entries need the module AND a permission of the module', () => {
  it('Super Admin and Admin see exactly what they saw before: every module entry', () => {
    const everything = [
      '/app',
      '/app/opd',
      '/app/ipd',
      '/app/pharmacy',
      '/app/lab',
      '/app/billing',
    ];
    expect(hrefs(SUPER_ADMIN)).toEqual(everything);
    expect(hrefs(ADMIN)).toEqual(everything);
  });

  it.each(['DOCTOR', 'NURSE', 'RECEPTIONIST'])(
    '%s sees exactly what they saw before: OPD and the shared entries, no Pharmacy',
    (key) => {
      expect(hrefs(template(key))).toEqual([
        '/app',
        '/app/opd',
        '/app/ipd',
        '/app/lab',
        '/app/billing',
      ]);
    },
  );

  it('a Pharmacist and a Pharmacy Admin see Dashboard and Pharmacy only: no OPD, IPD, Lab or Online booking', () => {
    expect(hrefs(template('PHARMACIST'))).toEqual(['/app', '/app/pharmacy']);
    expect(hrefs(template('PHARMACY_ADMIN'))).toEqual(['/app', '/app/pharmacy']);
  });

  it('a Doctor who also holds the stock-check permission is not a Pharmacy-only person', () => {
    expect(hrefs(template('DOCTOR'))).toEqual(SHARED_WITH_OPD);
    expect(template('DOCTOR')).toContain('pharmacy.stock.check');
  });

  it('a role with no permission for a module does not see it (no permission at all: only the shared entries)', () => {
    expect(hrefs([])).toEqual(SHARED);
    expect(hrefs(['patients.registry.read'])).toEqual(SHARED);
    expect(hrefs(['opd.queue.read'])).not.toContain('/app/pharmacy');
    expect(hrefs(['pharmacy.stock.read'])).not.toContain('/app/opd');
    expect(hrefs(['pharmacy.stock.read'])).toEqual(['/app', '/app/pharmacy']);
  });

  it('a module that is off is never shown, whatever the person holds', () => {
    const items = shellNavFromEnabledModules(
      [{ code: 'OPD', name: 'OPD' }],
      [...SUPER_ADMIN, 'pharmacy.stock.read'],
    );
    expect(items.map((i) => i.href)).toEqual(['/app', '/app/opd']);
  });

  it('every starting set matches the rule through the config only (no role name is used)', () => {
    for (const t of ROLE_TEMPLATES) {
      const shown = hrefs(t.permissions);
      expect(shown.includes('/app/opd')).toBe(t.permissions.some((p) => p.startsWith('opd.')));
      expect(shown.includes('/app/pharmacy')).toBe(
        // the doctor's stock-check permission is used from OPD and opens no Pharmacy section
        t.permissions.some((p) => p.startsWith('pharmacy.') && p !== 'pharmacy.stock.check'),
      );
    }
  });
});

describe('a module without a permission prefix has no permission codes in the catalog yet', () => {
  const seedsDir = join(__dirname, '../../../../api/prisma/seeds/modules');
  const prefixesInCatalog = new Set<string>();
  for (const file of readdirSync(seedsDir).filter((f) => f.endsWith('.ts') && f !== 'index.ts')) {
    for (const m of readFileSync(join(seedsDir, file), 'utf8').matchAll(/code:\s*'([a-z_]+)\./g)) {
      prefixesInCatalog.add(m[1]!);
    }
  }

  it('OPD and Pharmacy declare their prefix', () => {
    expect(MODULE_NAV_BY_CODE.OPD!.permissionPrefix).toBe('opd.');
    expect(MODULE_NAV_BY_CODE.PHARMACY!.permissionPrefix).toBe('pharmacy.');
  });

  it('IPD, LAB, RADIOLOGY and ONLINE_BOOKING have no codes yet; when one gets its first code its prefix must be set', () => {
    for (const [code, cfg] of Object.entries(MODULE_NAV_BY_CODE)) {
      if (!cfg.permissionPrefix) {
        expect(prefixesInCatalog.has(code.toLowerCase())).toBe(false);
      }
    }
  });
});
