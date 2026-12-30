import { staffCopy } from '@/config/staff-copy';
import {
  categorizeSettingsSections,
  SETTINGS_CATEGORIES,
  firstSectionRoute,
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
  SETTINGS_SECTION_REDIRECTS,
  groupSettingsSections,
  visibleSettingsSections,
} from './settings-sections';

describe('the settings menu', () => {
  it('every section belongs to a known group, and every group has its heading in the copy', () => {
    for (const section of SETTINGS_SECTIONS) {
      expect(SETTINGS_GROUPS).toContain(section.group);
    }
    for (const group of SETTINGS_GROUPS) {
      expect(staffCopy.settings.groups[group]).toBeTruthy();
    }
  });

  it('lists the sections under Hospital, People, Patients, OPD, Billing, Inpatient, Pharmacy and Radiology, in that order', () => {
    const grouped = groupSettingsSections(SETTINGS_SECTIONS).map((g) => [
      g.group,
      g.sections.map((s) => s.id),
    ]);
    expect(grouped).toEqual([
      ['hospital', ['branding', 'printing', 'print-values', 'print-library']],
      ['people', ['staff', 'roles', 'doctors']],
      ['patients', ['patient-registration', 'patient-numbers']],
      ['opd', ['opd-rules', 'vitals-fields', 'tests', 'upload-lists']],
      ['billing', ['prices', 'payment-modes', 'bill-numbers']],
      ['ipd', ['ipd-setup']],
      [
        'pharmacy',
        [
          'pharmacy-profile',
          'pharmacy-licences',
          'pharmacy-numbering',
          'pharmacy-rules',
          'pharmacy-prescriptions',
          'pharmacy-stock',
          'pharmacy-orders',
        ],
      ],
      ['radiology', ['radiology-scans', 'radiology-consumables', 'radiology-options']],
    ]);
  });

  it('every Settings page is in exactly one category of the hub, and Administration pages in none', () => {
    const listed = SETTINGS_CATEGORIES.flatMap((c) => [...c.sectionIds] as string[]);
    const settingsIds = SETTINGS_SECTIONS.filter((s) => !s.area).map((s) => s.id);
    expect([...listed].sort()).toEqual([...settingsIds].sort());
    expect(categorizeSettingsSections(SETTINGS_SECTIONS).map((c) => c.id)).toEqual([
      'general',
      'clinical',
      'billing',
      'printing',
      'pharmacy',
      'radiology',
    ]);
    expect(categorizeSettingsSections([])).toEqual([]);
  });

  it('the Prices section is for people who may change prices only', () => {
    expect(visibleSettingsSections(['hospital.settings.read']).some((s) => s.id === 'prices')).toBe(
      false,
    );
    expect(
      visibleSettingsSections(['hospital.settings.read', 'opd.prices.write']).some(
        (s) => s.id === 'prices',
      ),
    ).toBe(true);
  });

  it('Upload lists is for people who may change the masters only', () => {
    const has = (permissions: string[]) =>
      visibleSettingsSections(permissions).some((s) => s.id === 'upload-lists');
    expect(has(['hospital.settings.read'])).toBe(false);
    expect(has(['hospital.settings.read', 'opd.masters.write'])).toBe(true);
    // ONE page for every list: any one of the three permissions opens it
    expect(has(['pharmacy.masters.write'])).toBe(true);
    expect(has(['radiology.import'])).toBe(true);
    expect(SETTINGS_SECTIONS.some((s) => s.id === 'radiology-upload')).toBe(false);
    expect(SETTINGS_SECTION_REDIRECTS['radiology-upload']).toBe('upload-lists');
  });

  it('Print values are for people who may change OPD settings only', () => {
    const has = (permissions: string[]) =>
      visibleSettingsSections(permissions).some((s) => s.id === 'print-values');
    expect(has(['hospital.settings.read'])).toBe(false);
    expect(has(['hospital.settings.read', 'opd.settings.write'])).toBe(true);
  });

  it('Bill numbers need hospital-wide scope, not only the write permission', () => {
    const perms = ['hospital.settings.read', 'opd.settings.write'];
    expect(visibleSettingsSections(perms).some((s) => s.id === 'bill-numbers')).toBe(false);
    expect(
      visibleSettingsSections(perms, { canSwitchBranch: false }).some(
        (s) => s.id === 'bill-numbers',
      ),
    ).toBe(false);
    expect(
      visibleSettingsSections(perms, { canSwitchBranch: true }).some(
        (s) => s.id === 'bill-numbers',
      ),
    ).toBe(true);
  });

  it('Payment modes and Vitals fields are for people who may change the masters only', () => {
    for (const id of ['payment-modes', 'vitals-fields']) {
      const has = (permissions: string[]) =>
        visibleSettingsSections(permissions).some((s) => s.id === id);
      expect(has(['hospital.settings.read'])).toBe(false);
      expect(has(['hospital.settings.read', 'opd.masters.write'])).toBe(true);
    }
  });

  it('leaves out a heading with nothing under it, and keeps every section once', () => {
    const only = visibleSettingsSections(['hospital.settings.read']);
    const grouped = groupSettingsSections(only);
    expect(grouped.map((g) => g.group)).toEqual(['hospital', 'patients', 'opd']); // People needs its own permissions
    expect(grouped.flatMap((g) => g.sections)).toHaveLength(only.length);
    expect(groupSettingsSections([])).toEqual([]);
  });

  it('a person with the people permissions sees the Administration list with only what they may open', () => {
    const grouped = groupSettingsSections(
      visibleSettingsSections(['hospital.settings.read', 'user.read'], { area: 'administration' }),
    );
    expect(grouped.find((g) => g.group === 'people')!.sections.map((s) => s.id)).toEqual(['staff']);
  });
});

describe('the Pharmacy settings', () => {
  const pharmacyIds = visibleSettingsSections(['pharmacy.settings.write'], {
    enabledModules: ['PHARMACY'],
  }).map((s) => s.id);

  it('a Pharmacy Admin (settings.write, no hospital settings right) sees the seven Pharmacy pages', () => {
    expect(pharmacyIds).toEqual([
      'pharmacy-profile',
      'pharmacy-licences',
      'pharmacy-numbering',
      'pharmacy-rules',
      'pharmacy-prescriptions',
      'pharmacy-stock',
      'pharmacy-orders',
    ]);
  });

  it('they are hidden when the Pharmacy is off for the branch, and from anyone without the permission', () => {
    expect(
      visibleSettingsSections(['pharmacy.settings.write'], { enabledModules: ['OPD'] }),
    ).toEqual([]);
    expect(visibleSettingsSections(['pharmacy.settings.write'])).toEqual([]);
    expect(
      visibleSettingsSections(['hospital.settings.read', 'pharmacy.stock.read'], {
        enabledModules: ['PHARMACY'],
      }).filter((s) => s.group === 'pharmacy'),
    ).toEqual([]);
  });
});

describe('IPD setup in Settings', () => {
  const ids = (permissions: string[], enabledModules: string[]) =>
    visibleSettingsSections(permissions, { enabledModules }).map((s) => s.id);

  it('shows only with ipd.setup.write and the module on', () => {
    expect(ids(['ipd.setup.write'], ['IPD'])).toContain('ipd-setup');
    expect(ids(['ipd.setup.write'], [])).not.toContain('ipd-setup');
    expect(ids(['hospital.settings.read', 'ipd.admissions.create'], ['IPD'])).not.toContain(
      'ipd-setup',
    );
  });

  it('is where the Settings entry goes for someone who only sets up Inpatient', () => {
    expect(
      firstSectionRoute(['ipd.setup.write'], { area: 'settings', enabledModules: ['IPD'] }),
    ).toBe('/app/settings/ipd-setup');
  });
});
