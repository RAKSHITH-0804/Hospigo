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

/**
 * The Inpatient sections this person may open, in order: the ONE list behind the section tabs and the pages listed
 * under Inpatient in the sidebar (the API still decides every call).
 */
export function ipdSections(
  permissions: readonly string[] | undefined,
): { href: string; label: string }[] {
  const held = permissions ?? [];
  const tabs = staffCopy.ipd.tabs;
  const items: { href: string; label: string }[] = [];
  if (held.includes('ipd.board.read')) {
    items.push({ href: '/app/ipd', label: tabs.dashboard });
    items.push({ href: '/app/ipd/beds', label: tabs.board });
  }
  if (held.includes('ipd.admissions.read')) {
    items.push({ href: '/app/ipd/admissions', label: tabs.admissions });
  }
  if (held.includes('ipd.tally.sign')) {
    items.push({ href: '/app/ipd/tally', label: tabs.tally });
  }
  const decides = ['ipd.refunds.approve', 'ipd.setup.write', 'ipd.discounts.approve'];
  if (decides.some((code) => held.includes(code))) {
    items.push({ href: '/app/ipd/refunds', label: tabs.approvals });
  }
  // the dashboard, board and list carry their own "New admission" button; the tab is only for someone with none
  if (held.includes('ipd.admissions.create') && items.length === 0) {
    items.push({ href: '/app/ipd/admissions/new', label: tabs.newAdmission });
  }
  return items;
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
