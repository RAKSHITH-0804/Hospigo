import { hasPharmacyPermission } from './pharmacy';
import { shellNavFromEnabledModules } from './index';

const MODULES = [
  { code: 'OPD', name: 'OPD' },
  { code: 'PHARMACY', name: 'Pharmacy' },
];
const hrefs = (permissions?: readonly string[]) =>
  shellNavFromEnabledModules(MODULES, permissions).map((i) => i.href);

describe('Pharmacy in the sidebar', () => {
  it('shows to a person with a pharmacy permission', () => {
    expect(hrefs(['pharmacy.stock.read'])).toContain('/app/pharmacy');
  });

  it('is hidden from a person with no pharmacy permission, even when the module is on', () => {
    expect(hrefs(['opd.visits.read'])).not.toContain('/app/pharmacy');
    expect(hrefs([])).not.toContain('/app/pharmacy');
  });

  it('does not touch the other entries', () => {
    expect(hrefs(['opd.queue.read'])).toEqual(['/app', '/app/opd']);
    expect(hrefs(['opd.queue.read', 'pharmacy.stock.read'])).toEqual([
      '/app',
      '/app/opd',
      '/app/pharmacy',
    ]);
  });

  it('is hidden when the module is off for the branch', () => {
    const items = shellNavFromEnabledModules(
      [{ code: 'OPD', name: 'OPD' }],
      ['pharmacy.stock.read'],
    );
    expect(items.map((i) => i.href)).not.toContain('/app/pharmacy');
  });

  it('the doctor stock check tick alone does not open the Pharmacy section or its entry', () => {
    expect(hasPharmacyPermission(['pharmacy.stock.check'])).toBe(false);
    expect(hasPharmacyPermission(['opd.notes.write', 'pharmacy.stock.check'])).toBe(false);
    expect(hrefs(['opd.notes.write', 'pharmacy.stock.check'])).not.toContain('/app/pharmacy');
    // with another Pharmacy permission the entry shows as before
    expect(hasPharmacyPermission(['pharmacy.stock.check', 'pharmacy.stock.read'])).toBe(true);
    expect(hrefs(['pharmacy.stock.check', 'pharmacy.stock.read'])).toContain('/app/pharmacy');
  });

  it('hasPharmacyPermission needs the exact prefix', () => {
    expect(hasPharmacyPermission(['pharmacy.reports.read'])).toBe(true);
    expect(hasPharmacyPermission(['opd.visits.read'])).toBe(false);
    expect(hasPharmacyPermission(undefined)).toBe(false);
  });
});
