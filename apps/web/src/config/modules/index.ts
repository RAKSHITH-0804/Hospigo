import { staffCopy } from '@/config/staff-copy';

/**
 * Maps API module codes to hospital-shell nav entries.
 * Routes live here, the words in staff-copy/ — never hardcode hospital-specific module lists in components.
 */

import { IPD_MODULE_NAV } from './ipd';
import { OPD_MODULE_NAV } from './opd';
import { PHARMACY_MODULE_NAV, PHARMACY_PERMISSION_PREFIX } from './pharmacy';
import { RADIOLOGY_PERMISSION_PREFIX } from '@/config/radiology-permissions';
import { RADIOLOGY_MODULE_NAV } from './radiology';
import type { ModuleNavConfig } from './types';

export type { ModuleNavConfig } from './types';

/** Catalog of known clinical modules, merged from one file per module. Dashboard is always added separately. */
export const MODULE_NAV_BY_CODE: Record<string, ModuleNavConfig> = {
  ...OPD_MODULE_NAV,
  ...IPD_MODULE_NAV,
  ...PHARMACY_MODULE_NAV,
  ...RADIOLOGY_MODULE_NAV,
};

export type EnabledModuleRef = { code: string; name: string };

/** A group of items of the Pharmacy menu (Pharmacy mode of the sidebar): a small label and its links. */
export type ShellSubGroup = { label: string; items: ShellSubItem[] };
export type ShellSubItem = {
  /** The key of the Pharmacy nav config (dashboard, inbox, newSale ...). */
  key: string;
  href: string;
  label: string;
  /** The ?tab= value this item opens, when it is a tab of the same page. */
  tab?: string;
  /** Other path prefixes that make this item the current one. */
  alsoPaths?: readonly string[];
  /** Shows the number of prescriptions waiting. */
  badge?: 'rx';
};

export type ShellNavItem = {
  href: string;
  /** The address the item owns when that is not its own link (Administration and Settings open their first page). */
  match?: string;
  label: string;
  icon?: string;
  /** The pages inside the section, listed indented under it while the person is in that section. */
  children?: ShellNavChild[];
};

export type ShellNavChild = {
  href: string;
  label: string;
  /** The section's list page that also owns the pages of its records (a patient's own pages). */
  ownsRecords?: boolean;
};

/**
 * Build sidebar items: Dashboard first, then enabled modules present in the mapping.
 * Unknown codes are skipped (no hardcoding of a full hospital menu). Pass the person's permissions
 * and an entry that needs one (Pharmacy) is hidden from anyone without it.
 *
 * Entries WITHOUT a permission prefix are placeholders of modules that have no permission codes yet (Lab,
 * ...). They stay visible to every working role, but a person who holds Pharmacy permissions only (a
 * pharmacist) never sees them. When those modules get codes, they get a prefix and follow the main rule.
 */
/**
 * True when the person holds permissions and every one is a Pharmacy or a Radiology permission (a pharmacist, a
 * technician ...). Such a person has no use for the shared placeholder entries (Lab).
 */
function worksInModulesOnly(permissions: readonly string[] | undefined): boolean {
  const held = permissions ?? [];
  return (
    held.length > 0 &&
    held.every(
      (p) => p.startsWith(PHARMACY_PERMISSION_PREFIX) || p.startsWith(RADIOLOGY_PERMISSION_PREFIX),
    )
  );
}

export function shellNavFromEnabledModules(
  modules: EnabledModuleRef[],
  permissions?: readonly string[],
): ShellNavItem[] {
  const items: ShellNavItem[] = [
    { href: '/app', label: staffCopy.nav.dashboard, icon: 'dashboard' },
  ];
  const seenHrefs = new Set<string>(['/app']);
  const modulesOnly = worksInModulesOnly(permissions);
  for (const mod of modules) {
    const cfg = MODULE_NAV_BY_CODE[mod.code];
    if (!cfg) {
      continue;
    }
    if (seenHrefs.has(cfg.href)) {
      continue;
    }
    if (!cfg.permissionPrefix && modulesOnly) {
      continue;
    }
    // A module with a permission prefix shows only to people holding one (when the caller knows them).
    if (
      cfg.permissionPrefix &&
      permissions &&
      !permissions.some(
        (p) => p.startsWith(cfg.permissionPrefix as string) && !cfg.permissionIgnore?.includes(p),
      )
    ) {
      continue;
    }
    seenHrefs.add(cfg.href);
    items.push({ href: cfg.href, label: cfg.label, icon: cfg.icon });
  }
  return items;
}

/** Resolve module code for a staff app path (e.g. /app/opd → OPD). */
export function moduleCodeForAppPath(pathname: string): string | null {
  const normalized = pathname.replace(/\/$/, '') || '/app';
  if (normalized === '/app') {
    return null;
  }
  for (const [code, cfg] of Object.entries(MODULE_NAV_BY_CODE)) {
    if (normalized === cfg.href || normalized.startsWith(`${cfg.href}/`)) {
      return code;
    }
  }
  return null;
}
