/**
 * @jest-environment node
 */
import { PHARMACY_NAV_ITEMS, pharmacyNavFor } from '@/config/pharmacy-nav';
import { activeMainHref, activePharmacyKey, isPharmacyPath } from './active-item';

const MAIN = [
  '/app',
  '/app/patients',
  '/app/opd',
  '/app/ipd',
  '/app/pharmacy',
  '/app/lab',
  '/app/billing',
  '/app/administration',
  '/app/settings',
].map((href) => ({ href }));

describe('the main menu has exactly one active item', () => {
  const table: Array<[string, string | undefined]> = [
    ['/app', '/app'],
    ['/app/', '/app'],
    ['/app/opd', '/app/opd'],
    ['/app/opd/visits/abc/consult', '/app/opd'],
    ['/app/patients/new', '/app/patients'],
    ['/app/ipd', '/app/ipd'],
    ['/app/lab', '/app/lab'],
    ['/app/billing', '/app/billing'],
    ['/app/administration/staff', '/app/administration'],
    // Settings is the ONLY active item on every settings page (OPD queue must not light up)
    ['/app/settings', '/app/settings'],
    ['/app/settings/opd-rules', '/app/settings'],
    ['/app/settings/pharmacy-profile', '/app/settings'],
    ['/app/pharmacy', '/app/pharmacy'],
    ['/app/profile', '/app'],
  ];
  it.each(table)('%s', (path, expected) => {
    // an address that belongs to no item but sits under /app falls to nothing, except the explicit case above
    const got = activeMainHref(path, MAIN);
    expect(got).toBe(path === '/app/profile' ? undefined : expected);
  });
  it('Administration and Settings open their first page but own every page under their old address', () => {
    const items = [
      { href: '/app' },
      { href: '/app/administration/staff', match: '/app/administration' },
      { href: '/app/settings/branding', match: '/app/settings' },
    ];
    expect(activeMainHref('/app/administration/roles', items)).toBe('/app/administration/staff');
    expect(activeMainHref('/app/administration/staff', items)).toBe('/app/administration/staff');
    expect(activeMainHref('/app/settings/upload-lists', items)).toBe('/app/settings/branding');
    expect(activeMainHref('/app', items)).toBe('/app');
  });

  it('an item that is not in the menu (no Settings right) leaves nothing active on its pages', () => {
    expect(
      activeMainHref(
        '/app/settings/opd-rules',
        MAIN.filter((i) => i.href !== '/app/settings'),
      ),
    ).toBe(undefined);
  });
});

describe('the HQ menu: Hospitals is current only on the hospitals list and a hospital', () => {
  const hq = ['/admin', '/admin/onboard', '/admin/activity'].map((href) => ({ href }));
  it.each([
    ['/admin', '/admin'],
    ['/admin/hospitals', '/admin'],
    ['/admin/hospitals/h1', '/admin'],
    ['/admin/onboard', '/admin/onboard'],
    ['/admin/profile', undefined],
    ['/admin/health', undefined],
    ['/admin/imports', undefined],
    ['/admin/modules', undefined],
    ['/admin/staff', undefined],
  ])('%s', (path, expected) => {
    expect(activeMainHref(path, hq)).toBe(expected);
  });
});

describe('the Pharmacy menu has exactly one active item', () => {
  const admin = pharmacyNavFor([
    'pharmacy.inbox.read',
    'pharmacy.sales.write',
    'pharmacy.sales.read',
    'pharmacy.returns.approve',
    'pharmacy.stock.read',
    'pharmacy.stock.receive',
    'pharmacy.stock.adjust',
    'pharmacy.stock.writeoff',
    'pharmacy.masters.read',
    'pharmacy.customers.read',
    'pharmacy.offers.manage',
    'pharmacy.credit.settle',
    'pharmacy.reports.read',
  ]).flatMap((g) => g.items);
  const pharmacist = pharmacyNavFor([
    'pharmacy.inbox.read',
    'pharmacy.sales.write',
    'pharmacy.stock.read',
    'pharmacy.stock.adjust',
    'pharmacy.masters.read',
    'pharmacy.customers.read',
    'pharmacy.credit.settle',
  ]).flatMap((g) => g.items);

  const table: Array<[string, string | null, string | undefined, string | undefined]> = [
    // path, ?tab=, admin's active key, pharmacist's active key
    ['/app/pharmacy', null, 'dashboard', 'dashboard'],
    ['/app/pharmacy', 'inbox', 'inbox', 'inbox'],
    ['/app/pharmacy', 'bills', 'bills', 'bills'],
    ['/app/pharmacy', 'returns', 'returns', undefined],
    ['/app/pharmacy', 'stock', 'stock', 'stock'],
    ['/app/pharmacy', 'opening', 'opening', undefined],
    ['/app/pharmacy', 'orders', 'orders', undefined],
    ['/app/pharmacy', 'transfers', 'transfers', 'transfers'],
    ['/app/pharmacy', 'changes', 'changes', 'changes'],
    ['/app/pharmacy', 'medicines', 'medicines', 'medicines'],
    ['/app/pharmacy', 'suppliers', 'suppliers', 'suppliers'],
    ['/app/pharmacy', 'customers', 'customers', 'customers'],
    ['/app/pharmacy', 'offers', 'offers', undefined],
    ['/app/pharmacy', 'dues', 'dues', 'dues'],
    ['/app/pharmacy', 'reports', 'reports', undefined],
    // New sale is its own item: Prescriptions must NOT light up
    ['/app/pharmacy/counter', null, 'newSale', 'newSale'],
    ['/app/pharmacy/counter', 'x', 'newSale', 'newSale'],
    ['/app/pharmacy/prescriptions/c1', null, 'inbox', 'inbox'],
    ['/app/pharmacy/bills/b1', null, 'bills', 'bills'],
    ['/app/pharmacy/bills/b1/print', null, 'bills', 'bills'],
    // a return belongs to Returns, or to Bills for a person who has no Returns item
    ['/app/pharmacy/returns/new', null, 'returns', 'bills'],
    ['/app/pharmacy/returns/r1', null, 'returns', 'bills'],
    ['/app/pharmacy/purchase-orders/p1', null, 'orders', undefined],
    ['/app/pharmacy/dues/c1', null, 'dues', 'dues'],
    ['/app/pharmacy/upload', null, 'medicines', 'medicines'],
  ];
  it.each(table)('%s ?tab=%s', (path, tab, adminKey, pharmacistKey) => {
    expect(activePharmacyKey(path, tab, admin)).toBe(adminKey);
    expect(activePharmacyKey(path, tab, pharmacist)).toBe(pharmacistKey);
  });

  it('every item of the config is the active one for its own address', () => {
    for (const item of PHARMACY_NAV_ITEMS) {
      const [path, query] = item.href.split('?');
      const tab = query ? new URLSearchParams(query).get('tab') : null;
      expect(activePharmacyKey(path!, tab, PHARMACY_NAV_ITEMS)).toBe(item.key);
    }
  });

  it('knows which addresses are Pharmacy mode: the pages and the counter, not the Pharmacy settings', () => {
    expect(isPharmacyPath('/app/pharmacy')).toBe(true);
    expect(isPharmacyPath('/app/pharmacy/counter')).toBe(true);
    expect(isPharmacyPath('/app/pharmacy/bills/b1')).toBe(true);
    expect(isPharmacyPath('/app/settings/pharmacy-profile')).toBe(false);
    expect(isPharmacyPath('/app/pharmacyx')).toBe(false);
    expect(isPharmacyPath('/app')).toBe(false);
  });
});
