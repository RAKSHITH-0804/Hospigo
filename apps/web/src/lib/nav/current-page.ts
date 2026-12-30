/**
 * The last part of the breadcrumb, worked out from the menu data (the same rules that highlight the sidebar), so it
 * is there in the first paint and does not depend on what the page has drawn yet. Nothing is returned when the menus
 * do not know the page (the hospital home, a page outside every menu): the breadcrumb then reads the page's title.
 */
import type { ShellNavItem, ShellSubGroup } from '@/config/modules';
import { activeRadiologyKey } from '@/config/radiology-nav';
import { staffCopy } from '@/config/staff-copy';
import {
  activeChildHref,
  activePharmacyKey,
  isPharmacyPath,
  isRadiologyPath,
} from '@/lib/nav/active-item';

export function currentPageLabel({
  pathname,
  tab,
  currentItem,
  pharmacyGroups,
  radiologyItems,
  profile,
}: {
  pathname: string;
  /** The ?tab= value of the address (Pharmacy pages are tabs). */
  tab: string | null;
  /** The main menu item of this page, if one has it. */
  currentItem?: ShellNavItem;
  pharmacyGroups?: ShellSubGroup[];
  radiologyItems?: ReadonlyArray<{
    key: string;
    href: string;
    label: string;
    alsoPaths?: readonly string[];
  }>;
  /** The person's own profile page, which is in no menu. */
  profile?: { href: string; label: string };
}): string | undefined {
  // the home page's title is a greeting: it is named after the page has painted
  if (pathname === '/app') return undefined;
  if (isPharmacyPath(pathname) && pharmacyGroups?.length) {
    const items = pharmacyGroups.flatMap((group) => group.items);
    const key = activePharmacyKey(pathname, tab, items);
    return items.find((item) => item.key === key)?.label;
  }
  if (isRadiologyPath(pathname) && radiologyItems?.length) {
    const key = activeRadiologyKey(pathname, radiologyItems);
    return radiologyItems.find((item) => item.key === key)?.label;
  }
  if (profile && pathname === profile.href) return profile.label;
  // a new visit and the vitals of a visit are pages of their own, in no menu
  if (/^\/app\/patients\/[^/]+\/visits\/new$/.test(pathname)) {
    return staffCopy.opd.newVisit.title;
  }
  if (/^\/app\/opd\/visits\/[^/]+\/vitals$/.test(pathname)) {
    return staffCopy.opd.clinical.vitals.pageTitle;
  }
  if (!currentItem) return undefined;
  // a visit's consultation is a page of its own under the queue, in no menu
  if (/^\/app\/opd\/visits\/[^/]+\/consult$/.test(pathname)) {
    return staffCopy.opd.clinical.consult.crumb;
  }
  // a section lists its pages under it only when there is more than one
  const pages =
    currentItem.children && currentItem.children.length > 1 ? currentItem.children : undefined;
  const href = pages ? activeChildHref(pathname, currentItem, pages, tab) : undefined;
  return pages?.find((page) => page.href === href)?.label ?? currentItem.label;
}
