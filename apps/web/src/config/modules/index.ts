import { staffCopy } from '@/config/staff-copy';

/**
 * Maps API module codes to hospital-shell nav entries.
 * Routes live here, the words in staff-copy/ — never hardcode hospital-specific module lists in components.
 */

import { CORE_MODULE_NAV } from './core';
import { OPD_MODULE_NAV } from './opd';
import { PHARMACY_MODULE_NAV } from './pharmacy';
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
 * Unknown codes are skipped (no hardcoding of a full hospital menu).
 */
export function shellNavFromEnabledModules(modules: EnabledModuleRef[]): ShellNavItem[] {
  const items: ShellNavItem[] = [
    { href: '/app', label: staffCopy.nav.dashboard, icon: 'dashboard' },
  ];
  const seenHrefs = new Set<string>(['/app']);
  for (const mod of modules) {
    const cfg = MODULE_NAV_BY_CODE[mod.code];
    if (!cfg) {
      continue;
    }
    if (seenHrefs.has(cfg.href)) {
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
