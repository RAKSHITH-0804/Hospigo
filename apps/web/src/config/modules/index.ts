import { staffCopy } from '@/config/staff-copy';

/**
 * Maps API module codes to hospital-shell nav entries.
 * Routes live here, the words in staff-copy/ — never hardcode hospital-specific module lists in components.
 */

import { CORE_MODULE_NAV } from './core';
import { OPD_MODULE_NAV } from './opd';
import { isPharmacyOnly, PHARMACY_MODULE_NAV } from './pharmacy';
import { RADIOLOGY_MODULE_NAV } from './radiology';
import type { ModuleNavConfig } from './types';

export type { ModuleNavConfig } from './types';

/** Catalog of known clinical modules, merged from one file per module. Dashboard is always added separately. */
export const MODULE_NAV_BY_CODE: Record<string, ModuleNavConfig> = {
  ...OPD_MODULE_NAV,
  ...CORE_MODULE_NAV,
  ...PHARMACY_MODULE_NAV,
  ...RADIOLOGY_MODULE_NAV,
};

export type EnabledModuleRef = { code: string; name: string };

export type ShellNavItem = { href: string; label: string; icon?: string };

/**
 * Build sidebar items: Dashboard first, then enabled modules present in the mapping.
 * Unknown codes are skipped (no hardcoding of a full hospital menu). Pass the person's permissions
 * and an entry that needs one (Pharmacy) is hidden from anyone without it.
 *
 * Entries WITHOUT a permission prefix are placeholders of modules that have no permission codes yet (IPD, Lab,
 * Online booking). They stay visible to every working role, but a person who holds Pharmacy permissions only (a
 * pharmacist) never sees them. When those modules get codes, they get a prefix and follow the main rule.
 */
export function shellNavFromEnabledModules(
  modules: EnabledModuleRef[],
  permissions?: readonly string[],
): ShellNavItem[] {
  const items: ShellNavItem[] = [
    { href: '/app', label: staffCopy.nav.dashboard, icon: 'dashboard' },
  ];
  const seenHrefs = new Set<string>(['/app']);
  const pharmacyOnly = isPharmacyOnly(permissions);
  for (const mod of modules) {
    const cfg = MODULE_NAV_BY_CODE[mod.code];
    if (!cfg) {
      continue;
    }
    if (seenHrefs.has(cfg.href)) {
      continue;
    }
    if (!cfg.permissionPrefix && pharmacyOnly) {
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
