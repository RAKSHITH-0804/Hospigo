import {
  buildSearchPages,
  matchSearchPages,
  searchLinks,
  searchSettingsGroups,
  searchSourcesFor,
  type SearchPagesInput,
} from '@/config/search';

const ALL_MODULES = ['OPD', 'IPD', 'PHARMACY', 'RADIOLOGY', 'BILLING'];

describe('searchSourcesFor (which records may be asked at all)', () => {
  it('gives nothing without permissions', () => {
    expect(searchSourcesFor([], ALL_MODULES)).toEqual({
      patients: false,
      medicines: false,
      bills: null,
      testReceipts: false,
    });
    expect(searchSourcesFor(undefined, ALL_MODULES).patients).toBe(false);
  });

  it('gives nothing when the modules are off, whatever the person holds', () => {
    const everything = [
      'patients.registry.read',
      'pharmacy.masters.read',
      'pharmacy.sales.read',
      'opd.billing.read',
      'radiology.bills.read',
    ];
    expect(searchSourcesFor(everything, [])).toEqual({
      patients: false,
      medicines: false,
      bills: null,
      testReceipts: false,
    });
  });

  it('gives each kind with its own right and module', () => {
    expect(searchSourcesFor(['patients.registry.read'], ['OPD']).patients).toBe(true);
    expect(searchSourcesFor(['pharmacy.masters.read'], ['PHARMACY']).medicines).toBe(true);
    expect(searchSourcesFor(['pharmacy.sales.read'], ['PHARMACY']).bills).toBe('sales');
    expect(searchSourcesFor(['pharmacy.sales.write'], ['PHARMACY']).bills).toBe('sales/mine');
    expect(searchSourcesFor(['pharmacy.dispense.write'], ['PHARMACY']).bills).toBe('sales/mine');
    expect(searchSourcesFor(['opd.billing.read'], ['OPD']).testReceipts).toBe(true);
    expect(searchSourcesFor(['radiology.bills.read'], ['RADIOLOGY']).testReceipts).toBe(true);
    expect(searchSourcesFor(['radiology.bills.read'], ['OPD']).testReceipts).toBe(false);
  });
});

const BASE: SearchPagesInput = {
  items: [{ href: '/app', label: 'Dashboard', icon: 'dashboard' }],
  pharmacyGroups: [
    { label: '', items: [{ key: 'stock', href: '/app/pharmacy?tab=stock', label: 'Stock' }] },
  ],
  radiologyItems: [{ href: '/app/radiology/worklist', label: 'Worklist' }],
  settingsGroups: [
    { label: 'Hospital', items: [{ href: '/app/settings/branding', label: 'Branding' }] },
  ],
  investigations: { bill: 'combined', receipts: true, status: false },
};

const labels = (input: SearchPagesInput) => buildSearchPages(input).map((p) => p.label);

describe('buildSearchPages (only what the sidebar offers)', () => {
  it('leaves out a module or Settings menu that has no sidebar entry', () => {
    expect(labels(BASE)).toEqual(['Dashboard']);
  });

  it('adds the menus and sections of the entries that are there', () => {
    const pages = buildSearchPages({
      ...BASE,
      items: [
        {
          href: '/app/billing',
          label: 'Billing',
          icon: 'billing',
          children: [{ href: '/app/billing/collection', label: 'Daily collection' }],
        },
        { href: '/app/investigations', label: 'Investigations', icon: 'investigations' },
        { href: '/app/pharmacy', label: 'Pharmacy', icon: 'pharmacy' },
        { href: '/app/radiology', label: 'Radiology', icon: 'radiology' },
        { href: '/app/settings/branding', label: 'Settings', icon: 'settings' },
      ],
      profileHref: '/app/profile',
    });
    const by = (label: string) => pages.find((p) => p.label === label);
    expect(by('Daily collection')).toMatchObject({ context: 'Billing', group: 'reports' });
    expect(by('Stock')).toMatchObject({ context: 'Pharmacy', group: 'pages' });
    expect(by('Worklist')).toMatchObject({ context: 'Radiology' });
    expect(by('Branding')).toMatchObject({ context: 'Settings · Hospital', group: 'settings' });
    expect(by('Receipts')).toMatchObject({ href: '/app/investigations?tab=receipts' });
    expect(by('Scan status')).toBeUndefined();
    expect(by('My profile')).toBeTruthy();
  });

  it('matches every word against the name and where it sits, best first', () => {
    const pages = buildSearchPages({
      items: [
        {
          href: '/app/billing',
          label: 'Billing',
          children: [{ href: '/app/billing/dues', label: 'Dues' }],
        },
      ],
    });
    expect(matchSearchPages(pages, 'billing du').pages.map((p) => p.label)).toEqual(['Dues']);
    expect(matchSearchPages(pages, 'bil').pages.map((p) => p.label)).toEqual(['Billing', 'Dues']);
    expect(matchSearchPages(pages, '   ').pages).toEqual([]);
  });
});

describe('searchSettingsGroups', () => {
  const opts = { canSwitchBranch: false, enabledModules: ALL_MODULES };
  const hrefs = (permissions: string[]) =>
    searchSettingsGroups(permissions, opts).flatMap((g) => g.items.map((i) => i.href));

  it('follows the section page: without the hospital settings right only a module set-up opens', () => {
    expect(hrefs(['opd.masters.write'])).not.toContain('/app/settings/tests');
    expect(hrefs(['pharmacy.settings.write'])).toContain('/app/settings/pharmacy-rules');
    expect(hrefs(['opd.masters.write', 'hospital.settings.read'])).toContain('/app/settings/tests');
  });

  it('hides the set-up of a module that is off', () => {
    expect(
      searchSettingsGroups(['pharmacy.settings.write'], { ...opts, enabledModules: [] }),
    ).toEqual([]);
  });
});

describe('searchLinks', () => {
  it('carry ids and codes only', () => {
    expect(searchLinks.patient('p 1')).toBe('/app/patients/p%201');
    expect(searchLinks.medicine('A&B')).toBe('/app/pharmacy?tab=medicines&find=A%26B');
    expect(searchLinks.bill('s1')).toBe('/app/pharmacy?tab=bills&bill=s1');
    expect(searchLinks.testReceipt('T/1')).toBe('/app/investigations?tab=receipts&find=T%2F1');
  });
});
