import { staffCopy } from '@/config/staff-copy';
import type { ModuleNavConfig } from './types';

/** Every Pharmacy permission code starts with this (the API catalog has the full list). */
export const PHARMACY_PERMISSION_PREFIX = 'pharmacy.';

/**
 * The doctor's stock check is used from the prescription box in OPD. It does not open the Pharmacy section: a
 * doctor who holds only this tick has no Pharmacy page to go to.
 */
export const PHARMACY_STOCK_CHECK_PERMISSION = 'pharmacy.stock.check';
const NOT_A_SECTION: readonly string[] = [PHARMACY_STOCK_CHECK_PERMISSION];

/** True when the person holds at least one Pharmacy permission that opens the Pharmacy section. */
export function hasPharmacyPermission(permissions: readonly string[] | undefined): boolean {
  return (permissions ?? []).some(
    (p) => p.startsWith(PHARMACY_PERMISSION_PREFIX) && !NOT_A_SECTION.includes(p),
  );
}

/** Navigation of the Pharmacy module. Add its entries here (and nowhere else). */
export const PHARMACY_MODULE_NAV: Record<string, ModuleNavConfig> = {
  PHARMACY: {
    label: staffCopy.nav.pharmacy,
    href: '/app/pharmacy',
    icon: 'pharmacy',
    permissionPrefix: PHARMACY_PERMISSION_PREFIX,
    permissionIgnore: NOT_A_SECTION,
  },
};
