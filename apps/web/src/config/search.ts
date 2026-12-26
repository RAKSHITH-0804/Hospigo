import { billingTabHref } from '@/config/billing';
import {
  INVESTIGATIONS_HREF,
  investigationsAccess,
  type InvestigationsAccess,
} from '@/config/investigations';
import type { ShellNavItem, ShellSubGroup } from '@/config/modules';
import { RADIOLOGY_HOME_HREF } from '@/config/modules/radiology';
import { PHARMACY_HOME_HREF } from '@/config/pharmacy-nav';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import {
  groupSettingsSections,
  isModuleGroup,
  visibleSettingsSections,
} from '@/config/settings-sections';
import { staffCopy } from '@/config/staff-copy';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';

/**
 * The search box of the top bar. Two kinds of result:
 *  - places: built by the server layouts from the SAME menu, settings and section lists they give the sidebar,
 *    so a person never finds a page their menu does not offer;
 *  - records: asked from existing list endpoints, only for the kinds this person may read (searchSourcesFor).
 * The API still decides every call.
 */
export const SEARCH_CONFIG = {
  /** Rows shown per group. */
  recordLimit: 5,
  pageLimit: 6,
  /** Shortest text sent for medicines and bills (patients use the patient list's own minimum). */
  recordMinLength: 2,
} as const;

export type SearchPageGroup = 'pages' | 'settings' | 'reports';

export type SearchPage = {
  label: string;
  /** Where it sits (Billing, Pharmacy, a settings heading). */
  context?: string;
  href: string;
  group: SearchPageGroup;
  icon?: string;
};

/** Which record lists may be asked. False or null: no request is ever sent for that kind. */
export type SearchSources = {
  patients: boolean;
  medicines: boolean;
  /** 'sales' every bill of the branch, 'sales/mine' only the person's own. */
  bills: 'sales' | 'sales/mine' | null;
  testReceipts: boolean;
};

export const NO_SEARCH_SOURCES: SearchSources = {
  patients: false,
  medicines: false,
  bills: null,
  testReceipts: false,
};

/** The record kinds this person may search: the permission of the list AND its module on for the branch. */
export function searchSourcesFor(
  permissions: readonly string[] | undefined,
  enabledModules: readonly string[],
): SearchSources {
  const may = (code: string) => (permissions ?? []).includes(code);
  const pharmacy = enabledModules.includes('PHARMACY');
  return {
    patients: enabledModules.includes('OPD') && may('patients.registry.read'),
    medicines: pharmacy && may(PHARMACY_PERMISSION.mastersRead),
    bills: !pharmacy
      ? null
      : may(PHARMACY_PERMISSION.salesRead)
        ? 'sales'
        : may(PHARMACY_PERMISSION.salesWrite) || may(PHARMACY_PERMISSION.dispenseWrite)
          ? 'sales/mine'
          : null,
    testReceipts: investigationsAccess(permissions, enabledModules).receipts,
  };
}

type SettingsSearchGroup = { label: string; items: readonly { href: string; label: string }[] };

/** The settings sections this person can really open (the same rule as the section page). */
export function searchSettingsGroups(
  permissions: readonly string[] | undefined,
  opts: { canSwitchBranch: boolean; enabledModules: readonly string[] },
): SettingsSearchGroup[] {
  const mayReadHospital = permissions?.includes('hospital.settings.read') ?? false;
  return groupSettingsSections(
    visibleSettingsSections(permissions, opts).filter(
      (s) => mayReadHospital || isModuleGroup(s.group) || Boolean(s.anyPermission),
    ),
  ).map((g) => ({
    label: staffCopy.settings.groups[g.group],
    items: g.sections.map((s) => ({
      href: s.route,
      label: staffCopy.settings.sections[s.copyKey],
    })),
  }));
}

const REPORT_HREFS: readonly string[] = [
  billingTabHref('collection'),
  pharmacyTabHref('reports'),
  `${RADIOLOGY_HOME_HREF}/totals`,
];

export type SearchPagesInput = {
  /** The sidebar entries, already filtered for the person (with their sections as children). */
  items: readonly ShellNavItem[];
  /** The Pharmacy, Radiology and Settings menus: used only when the sidebar has their entry. */
  pharmacyGroups?: readonly ShellSubGroup[];
  radiologyItems?: readonly { href: string; label: string }[];
  settingsGroups?: readonly SettingsSearchGroup[];
  /** The tabs of the Investigations page: used only when the sidebar has its entry. */
  investigations?: InvestigationsAccess;
  profileHref?: string | null;
};

export function buildSearchPages(input: SearchPagesInput): SearchPage[] {
  const out: SearchPage[] = [];
  const seen = new Set<string>();
  const add = (label: string, href: string, context?: string, icon?: string, settings = false) => {
    const key = `${href}|${label}|${context ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    const group = settings ? 'settings' : REPORT_HREFS.includes(href) ? 'reports' : 'pages';
    out.push({ label, href, context, icon, group });
  };
  const entry = (href: string) => input.items.find((i) => i.href === href);

  for (const item of input.items) {
    add(item.label, item.href, undefined, item.icon);
    for (const child of item.children ?? []) add(child.label, child.href, item.label, item.icon);
  }
  const pharmacy = entry(PHARMACY_HOME_HREF);
  if (pharmacy) {
    for (const group of input.pharmacyGroups ?? []) {
      for (const i of group.items) add(i.label, i.href, pharmacy.label, pharmacy.icon);
    }
  }
  const radiology = entry(RADIOLOGY_HOME_HREF);
  if (radiology) {
    for (const i of input.radiologyItems ?? []) {
      add(i.label, i.href, radiology.label, radiology.icon);
    }
  }
  const investigations = entry(INVESTIGATIONS_HREF);
  const access = input.investigations;
  if (investigations && access) {
    const tabs = staffCopy.investigations.tabs;
    const at = (tab: string) => `${INVESTIGATIONS_HREF}?tab=${tab}`;
    const { label, icon } = investigations;
    if (access.bill) add(tabs.bill, INVESTIGATIONS_HREF, label, icon);
    if (access.receipts) add(tabs.receipts, at('receipts'), label, icon);
    if (access.status) add(tabs.status, at('status'), label, icon);
  }
  const settings = input.items.find((i) => i.icon === 'settings');
  if (settings) {
    for (const group of input.settingsGroups ?? []) {
      for (const i of group.items) {
        add(i.label, i.href, `${settings.label} · ${group.label}`, 'settings', true);
      }
    }
  }
  if (input.profileHref) add(staffCopy.shell.myProfile, input.profileHref, undefined, 'profile');
  return out;
}

/** Where a record opens. No names or other patient details ever go into the address. */
export const searchLinks = {
  patient: (id: string) => `/app/patients/${encodeURIComponent(id)}`,
  medicine: (code: string) => `${pharmacyTabHref('medicines')}&find=${encodeURIComponent(code)}`,
  bill: (id: string) => `${pharmacyTabHref('bills')}&bill=${encodeURIComponent(id)}`,
  testReceipt: (billNumber: string) =>
    `${INVESTIGATIONS_HREF}?tab=receipts&find=${encodeURIComponent(billNumber)}`,
} as const;

/** The places that hold every word typed, best first (the label starts with it, holds it, then the rest). */
export function matchSearchPages(
  pages: readonly SearchPage[],
  query: string,
  limit: number = SEARCH_CONFIG.pageLimit,
): Record<SearchPageGroup, SearchPage[]> {
  const out: Record<SearchPageGroup, SearchPage[]> = { pages: [], settings: [], reports: [] };
  const text = query.trim().toLowerCase();
  if (!text) return out;
  const words = text.split(/\s+/);
  const rank = (p: SearchPage) => {
    const label = p.label.toLowerCase();
    return label.startsWith(text) ? 0 : label.includes(text) ? 1 : 2;
  };
  const hits = pages
    .filter((p) => {
      const hay = `${p.label} ${p.context ?? ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => rank(a) - rank(b));
  for (const page of hits) {
    if (out[page.group].length < limit) out[page.group].push(page);
  }
  return out;
}
