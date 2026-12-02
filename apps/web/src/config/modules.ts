import { staffCopy } from '@/config/staff-copy';

/**
 * Maps API module codes to hospital-shell nav entries.
 * Routes live here, the words in staff-copy.ts — never hardcode hospital-specific module lists in components.
 */

export type ModuleNavConfig = {
  label: string;
  href: string;
  /** Optional icon key for future use (not rendered yet). */
  icon: string;
};

/** Catalog of known clinical modules. Dashboard is always added separately. */
export const MODULE_NAV_BY_CODE: Record<string, ModuleNavConfig> = {
  OPD: { label: staffCopy.nav.opdQueue, href: '/app/opd', icon: 'opd' },
  IPD: { label: staffCopy.nav.ipdWards, href: '/app/ipd', icon: 'ipd' },
  PHARMACY: { label: staffCopy.nav.pharmacy, href: '/app/pharmacy', icon: 'pharmacy' },
  LAB: { label: staffCopy.nav.labRadiology, href: '/app/lab', icon: 'lab' },
  RADIOLOGY: { label: staffCopy.nav.labRadiology, href: '/app/lab', icon: 'lab' },
  ONLINE_BOOKING: { label: staffCopy.nav.onlineBooking, href: '/app/billing', icon: 'booking' },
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
