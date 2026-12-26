/**
 * Settings sections: ONE list drives the section nav, the redirect from /app/settings
 * and the per-section permission check. A later step adds one entry here (plus its
 * copy and content); nothing else in the settings frame changes.
 *
 * Sections are shown under group headings (Hospital, People, Patients, OPD). A new area
 * of settings goes into the group it belongs to; a whole new group is one entry in
 * SETTINGS_GROUPS plus its heading in the copy file.
 */

export const SETTINGS_BASE_ROUTE = '/app/settings';
/** Staff, Roles and Doctors are management, not configuration: they live in Administration (Phase 2.3). */
export const ADMINISTRATION_BASE_ROUTE = '/app/administration';

export type SettingsArea = 'settings' | 'administration';

/** The headings of the settings menu, in the order they are shown. */
export const SETTINGS_GROUPS = [
  'hospital',
  'people',
  'patients',
  'opd',
  'billing',
  'ipd',
  'pharmacy',
  'radiology',
] as const;
export type SettingsGroup = (typeof SETTINGS_GROUPS)[number];

export type SettingsSection = {
  /** URL segment: /app/settings/<id>. */
  id: string;
  /** The heading it is listed under. */
  group: SettingsGroup;
  /** Key of staffCopy.settings.sections for the nav label. */
  copyKey:
    | 'patientRegistration'
    | 'patientNumbers'
    | 'doctors'
    | 'printing'
    | 'printValues'
    | 'printLibrary'
    | 'opdRules'
    | 'staff'
    | 'roles'
    | 'branding'
    | 'prices'
    | 'uploadLists'
    | 'tests'
    | 'paymentModes'
    | 'vitalsFields'
    | 'billNumbers'
    | 'ipdSetup'
    | 'pharmacyProfile'
    | 'pharmacyLicences'
    | 'pharmacyNumbering'
    | 'pharmacyRules'
    | 'pharmacyPrescriptions'
    | 'pharmacyStock'
    | 'pharmacyOrders'
    | 'radiologyScans'
    | 'radiologyConsumables'
    | 'radiologyOptions';
  route: string;
  /** Where it lives: Settings (configuration, the default) or Administration (people). */
  area?: 'administration';
  /** Permission needed to view the section (changing needs the matching write permission). */
  permission: string;
  /** A section with several ways in (Upload lists): any ONE of these permissions opens it. */
  anyPermission?: readonly string[];
  /**
   * When true, only hospital-wide Admins (session.canSwitchBranch) see the item. Branch Admins
   * share the permission code but the API refuses them; hiding avoids a dead 403 link.
   */
  hospitalWideOnly?: boolean;
  /** The module that must be on for the branch (a Pharmacy section is hidden when the Pharmacy is off). */
  module?: string;
};

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  // Hospital
  {
    id: 'branding',
    group: 'hospital',
    copyKey: 'branding',
    route: `${SETTINGS_BASE_ROUTE}/branding`,
    permission: 'hospital.settings.read',
  },
  {
    id: 'printing',
    group: 'hospital',
    copyKey: 'printing',
    route: `${SETTINGS_BASE_ROUTE}/printing`,
    permission: 'hospital.settings.read',
  },
  {
    id: 'print-values',
    group: 'hospital',
    copyKey: 'printValues',
    route: `${SETTINGS_BASE_ROUTE}/print-values`,
    permission: 'opd.settings.write',
  },
  {
    id: 'print-library',
    group: 'hospital',
    copyKey: 'printLibrary',
    route: `${SETTINGS_BASE_ROUTE}/print-library`,
    permission: 'print.templates.choose',
  },
  // People
  {
    id: 'staff',
    group: 'people',
    copyKey: 'staff',
    route: `${ADMINISTRATION_BASE_ROUTE}/staff`,
    area: 'administration',
    permission: 'user.read',
  },
  {
    id: 'roles',
    group: 'people',
    copyKey: 'roles',
    route: `${ADMINISTRATION_BASE_ROUTE}/roles`,
    area: 'administration',
    permission: 'role.read',
  },
  {
    id: 'doctors',
    group: 'people',
    copyKey: 'doctors',
    route: `${ADMINISTRATION_BASE_ROUTE}/doctors`,
    area: 'administration',
    permission: 'opd.doctors.read',
  },
  // Patients
  {
    id: 'patient-registration',
    group: 'patients',
    copyKey: 'patientRegistration',
    route: `${SETTINGS_BASE_ROUTE}/patient-registration`,
    permission: 'hospital.settings.read',
  },
  {
    id: 'patient-numbers',
    group: 'patients',
    copyKey: 'patientNumbers',
    route: `${SETTINGS_BASE_ROUTE}/patient-numbers`,
    permission: 'hospital.settings.read',
  },
  // OPD
  {
    id: 'opd-rules',
    group: 'opd',
    copyKey: 'opdRules',
    route: `${SETTINGS_BASE_ROUTE}/opd-rules`,
    permission: 'hospital.settings.read',
  },
  {
    id: 'vitals-fields',
    group: 'opd',
    copyKey: 'vitalsFields',
    route: `${SETTINGS_BASE_ROUTE}/vitals-fields`,
    permission: 'opd.masters.write',
  },
  {
    id: 'tests',
    group: 'opd',
    copyKey: 'tests',
    route: `${SETTINGS_BASE_ROUTE}/tests`,
    permission: 'opd.masters.write',
  },
  {
    id: 'prices',
    group: 'billing',
    copyKey: 'prices',
    route: `${SETTINGS_BASE_ROUTE}/prices`,
    // Prices are shown and changed by Admin and SuperAdmin only.
    permission: 'opd.prices.write',
  },
  {
    id: 'payment-modes',
    group: 'billing',
    copyKey: 'paymentModes',
    route: `${SETTINGS_BASE_ROUTE}/payment-modes`,
    permission: 'opd.masters.write',
  },
  {
    id: 'bill-numbers',
    group: 'billing',
    copyKey: 'billNumbers',
    route: `${SETTINGS_BASE_ROUTE}/bill-numbers`,
    // Money numbering is hospital-wide only; Branch Admins get 403 from the API.
    permission: 'opd.settings.write',
    hospitalWideOnly: true,
  },
  {
    id: 'upload-lists',
    group: 'opd',
    copyKey: 'uploadLists',
    route: `${SETTINGS_BASE_ROUTE}/upload-lists`,
    // The price lists inside also need opd.prices.write (the API checks it for each list).
    permission: 'opd.masters.write',
    // ONE page for every list: the person sees the lists their own permissions allow (the API decides each one).
    anyPermission: ['opd.masters.write', 'pharmacy.masters.write', 'radiology.import'],
  },
  // Inpatient: room categories and rates, wards and beds, and the daily amounts.
  {
    id: 'ipd-setup',
    group: 'ipd',
    copyKey: 'ipdSetup',
    route: `${SETTINGS_BASE_ROUTE}/ipd-setup`,
    permission: 'ipd.setup.write',
    module: 'IPD',
  },
  // Pharmacy: all set-up of the Pharmacy lives here, away from the daily work screens.
  {
    id: 'pharmacy-profile',
    group: 'pharmacy',
    copyKey: 'pharmacyProfile',
    route: `${SETTINGS_BASE_ROUTE}/pharmacy-profile`,
    permission: 'pharmacy.settings.write',
    module: 'PHARMACY',
  },
  {
    id: 'pharmacy-licences',
    group: 'pharmacy',
    copyKey: 'pharmacyLicences',
    route: `${SETTINGS_BASE_ROUTE}/pharmacy-licences`,
    permission: 'pharmacy.settings.write',
    module: 'PHARMACY',
  },
  {
    id: 'pharmacy-numbering',
    group: 'pharmacy',
    copyKey: 'pharmacyNumbering',
    route: `${SETTINGS_BASE_ROUTE}/pharmacy-numbering`,
    permission: 'pharmacy.settings.write',
    module: 'PHARMACY',
  },
  {
    id: 'pharmacy-rules',
    group: 'pharmacy',
    copyKey: 'pharmacyRules',
    route: `${SETTINGS_BASE_ROUTE}/pharmacy-rules`,
    permission: 'pharmacy.settings.write',
    module: 'PHARMACY',
  },
  {
    id: 'pharmacy-prescriptions',
    group: 'pharmacy',
    copyKey: 'pharmacyPrescriptions',
    route: `${SETTINGS_BASE_ROUTE}/pharmacy-prescriptions`,
    permission: 'pharmacy.settings.write',
    module: 'PHARMACY',
  },
  {
    id: 'pharmacy-stock',
    group: 'pharmacy',
    copyKey: 'pharmacyStock',
    route: `${SETTINGS_BASE_ROUTE}/pharmacy-stock`,
    permission: 'pharmacy.settings.write',
    module: 'PHARMACY',
  },
  {
    id: 'pharmacy-orders',
    group: 'pharmacy',
    copyKey: 'pharmacyOrders',
    route: `${SETTINGS_BASE_ROUTE}/pharmacy-orders`,
    permission: 'pharmacy.settings.write',
    module: 'PHARMACY',
  },
  // Radiology: the scans and their prices, the contrast and film items, and the Excel upload of the scan list.
  {
    id: 'radiology-scans',
    group: 'radiology',
    copyKey: 'radiologyScans',
    route: `${SETTINGS_BASE_ROUTE}/radiology-scans`,
    permission: 'radiology.catalogue.read',
    module: 'RADIOLOGY',
  },
  {
    id: 'radiology-consumables',
    group: 'radiology',
    copyKey: 'radiologyConsumables',
    route: `${SETTINGS_BASE_ROUTE}/radiology-consumables`,
    permission: 'radiology.stock.adjust',
    module: 'RADIOLOGY',
  },
  {
    id: 'radiology-options',
    group: 'radiology',
    copyKey: 'radiologyOptions',
    route: `${SETTINGS_BASE_ROUTE}/radiology-options`,
    permission: 'radiology.settings.write',
    module: 'RADIOLOGY',
  },
];

/**
 * The categories of the Settings hub (design: General, Clinical, Billing, Printing, Pharmacy, Radiology), in that
 * order. Every page of the Settings area is in exactly ONE category (a test pins it); a new page is added here too.
 */
export const SETTINGS_CATEGORIES = [
  { id: 'general', sectionIds: ['branding', 'upload-lists'] },
  {
    id: 'clinical',
    sectionIds: [
      'patient-registration',
      'patient-numbers',
      'opd-rules',
      'vitals-fields',
      'tests',
      'ipd-setup',
    ],
  },
  { id: 'billing', sectionIds: ['prices', 'payment-modes', 'bill-numbers'] },
  { id: 'printing', sectionIds: ['printing', 'print-values', 'print-library'] },
  {
    id: 'pharmacy',
    sectionIds: [
      'pharmacy-profile',
      'pharmacy-licences',
      'pharmacy-numbering',
      'pharmacy-rules',
      'pharmacy-prescriptions',
      'pharmacy-stock',
      'pharmacy-orders',
    ],
  },
  {
    id: 'radiology',
    sectionIds: ['radiology-scans', 'radiology-consumables', 'radiology-options'],
  },
] as const;
export type SettingsCategoryId = (typeof SETTINGS_CATEGORIES)[number]['id'];

export type SettingsCategory = { id: SettingsCategoryId; sections: SettingsSection[] };

/** The sections under their categories (a category with nothing to show is left out). */
export function categorizeSettingsSections(
  sections: readonly SettingsSection[],
): SettingsCategory[] {
  return SETTINGS_CATEGORIES.map(({ id, sectionIds }) => ({
    id,
    sections: sections.filter((s) => (sectionIds as readonly string[]).includes(s.id)),
  })).filter((category) => category.sections.length > 0);
}

/**
 * The Settings pages this person can really open: hospital.settings.read opens every page their permissions list,
 * and an Inpatient, Pharmacy, Radiology or Upload lists right opens its own without it. The hub, the section page
 * and the search all use this one rule.
 */
export function openableSettingsSections(
  permissions: readonly string[] | undefined,
  opts: { canSwitchBranch?: boolean; enabledModules?: readonly string[] },
): SettingsSection[] {
  const mayReadHospital = permissions?.includes('hospital.settings.read') ?? false;
  return visibleSettingsSections(permissions, { ...opts, area: 'settings' }).filter(
    (s) => mayReadHospital || isModuleGroup(s.group) || Boolean(s.anyPermission),
  );
}

/** A module's set-up opens with that module's own permission, without the hospital settings right. */
export function isModuleGroup(group: SettingsGroup | undefined): boolean {
  return group === 'ipd' || group === 'pharmacy' || group === 'radiology';
}

/** True when the person holds the section's permission (or any one of its several ways in). */
export function mayOpenSection(
  section: SettingsSection,
  permissions: readonly string[] | undefined,
): boolean {
  return (section.anyPermission ?? [section.permission]).some((p) => permissions?.includes(p));
}

/** Old addresses that now open another section (bookmarks keep working). */
export const SETTINGS_SECTION_REDIRECTS: Readonly<Record<string, string>> = {
  'radiology-upload': 'upload-lists',
};

/**
 * The page a menu entry opens: the first section this person may use (Administration and Settings have no landing page
 * of their own). Settings follows the same rule as the section page: hospital.settings.read opens every section, and an
 * Inpatient, Pharmacy, Radiology or Upload lists right opens its own.
 */
export function firstSectionRoute(
  permissions: readonly string[] | undefined,
  opts: { area: SettingsArea; canSwitchBranch?: boolean; enabledModules?: readonly string[] },
): string | null {
  const mayReadHospital = permissions?.includes('hospital.settings.read') ?? false;
  const sections = visibleSettingsSections(permissions, opts).filter(
    (s) =>
      opts.area === 'administration' ||
      mayReadHospital ||
      isModuleGroup(s.group) ||
      Boolean(s.anyPermission),
  );
  // a section with several ways in (Upload lists) is never the first choice when the person has a section of their own area
  const own = sections.filter((s) => !s.anyPermission);
  return (own[0] ?? sections[0])?.route ?? null;
}

/** Sections the user may see, in list order. */
export function visibleSettingsSections(
  permissions: readonly string[] | undefined,
  opts?: {
    canSwitchBranch?: boolean;
    area?: SettingsArea;
    /** Codes of the modules that are on for the branch; a section of a module not listed is hidden. */
    enabledModules?: readonly string[];
  },
): SettingsSection[] {
  const hospitalWide = opts?.canSwitchBranch === true;
  const area = opts?.area ?? 'settings';
  return SETTINGS_SECTIONS.filter((section) => {
    if ((section.area ?? 'settings') !== area) {
      return false;
    }
    if (!mayOpenSection(section, permissions)) {
      return false;
    }
    if (section.hospitalWideOnly && !hospitalWide) {
      return false;
    }
    if (section.module && !(opts?.enabledModules ?? []).includes(section.module)) {
      return false;
    }
    return true;
  });
}

/** The sections under their headings (a heading with nothing to show is left out). */
export function groupSettingsSections(
  sections: readonly SettingsSection[],
): Array<{ group: SettingsGroup; sections: SettingsSection[] }> {
  return SETTINGS_GROUPS.map((group) => ({
    group,
    sections: sections.filter((section) => section.group === group),
  })).filter((entry) => entry.sections.length > 0);
}

export function findSettingsSection(id: string): SettingsSection | undefined {
  return SETTINGS_SECTIONS.find((section) => section.id === id);
}
