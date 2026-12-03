import { staffCopy } from '@/config/staff-copy';
import type { ModuleNavConfig } from './types';

/** Every Pharmacy permission code starts with this (the API catalog has the full list). */
export const PHARMACY_PERMISSION_PREFIX = 'pharmacy.';

/** True when the person holds at least one Pharmacy permission. */
export function hasPharmacyPermission(permissions: readonly string[] | undefined): boolean {
  return (permissions ?? []).some((p) => p.startsWith(PHARMACY_PERMISSION_PREFIX));
}

/** Navigation of the Pharmacy module. Add its entries here (and nowhere else). */
export const PHARMACY_MODULE_NAV: Record<string, ModuleNavConfig> = {
  PHARMACY: {
    label: staffCopy.nav.pharmacy,
    href: '/app/pharmacy',
    icon: 'pharmacy',
    permissionPrefix: PHARMACY_PERMISSION_PREFIX,
  },
};
