import { staffCopy } from '@/config/staff-copy';
import type { ModuleNavConfig } from './types';

/** Every Inpatient permission code starts with this (the API catalog has the full list). */
export const IPD_PERMISSION_PREFIX = 'ipd.';

/** True when the person holds at least one Inpatient permission. */
export function hasIpdPermission(permissions: readonly string[] | undefined): boolean {
  return (permissions ?? []).some((p) => p.startsWith(IPD_PERMISSION_PREFIX));
}

/**
 * The login of an outside (visiting) doctor: the API gives it the signing code and nothing else, so the
 * signing page is the only page it has.
 */
export function isVisitingDoctorOnly(permissions: readonly string[] | undefined): boolean {
  return permissions?.length === 1 && permissions[0] === 'ipd.tally.sign';
}

/** Navigation of the Inpatient module. Add its entries here (and nowhere else). */
export const IPD_MODULE_NAV: Record<string, ModuleNavConfig> = {
  IPD: {
    label: staffCopy.nav.ipdWards,
    href: '/app/ipd',
    icon: 'ipd',
    permissionPrefix: IPD_PERMISSION_PREFIX,
  },
};
