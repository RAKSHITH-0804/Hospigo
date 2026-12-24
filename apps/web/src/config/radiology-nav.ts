import { RADIOLOGY_HOME_HREF } from '@/config/modules/radiology';
import { RADIOLOGY_NOT_A_SECTION, RADIOLOGY_PERMISSION as P } from '@/config/radiology-permissions';

/**
 * The Radiology sub-menu of the sidebar: ONE list drives the menu and which items a role sees. An item shows only
 * when the person holds a permission that opens it (the API still decides every call). Each item is a page of its own.
 */
export type RadiologyNavItem = {
  /** Key of the copy (staffCopy.radiology.nav.items). */
  key: string;
  href: string;
  /** Other path prefixes that belong to this item. */
  alsoPaths?: readonly string[];
  allowed: (may: (code: string) => boolean) => boolean;
};

const SECTION_PERMISSIONS: readonly string[] = Object.values(P).filter(
  (code) => !RADIOLOGY_NOT_A_SECTION.includes(code),
);

export const RADIOLOGY_NAV_ITEMS: readonly RadiologyNavItem[] = [
  {
    key: 'dashboard',
    href: RADIOLOGY_HOME_HREF,
    allowed: (may) => SECTION_PERMISSIONS.some(may),
  },
  {
    key: 'worklist',
    href: `${RADIOLOGY_HOME_HREF}/worklist`,
    allowed: (may) => may(P.worklistRead),
  },
  {
    key: 'reports',
    href: `${RADIOLOGY_HOME_HREF}/reports`,
    // the radiologist, or an admin who works the list and may read reports (a technician has no use for the reports)
    allowed: (may) => may(P.reportUpload) || (may(P.worklistRead) && may(P.reportRead)),
  },
  {
    key: 'totals',
    href: `${RADIOLOGY_HOME_HREF}/totals`,
    allowed: (may) => may(P.reportsRead),
  },
];

/** The items this person may open, in menu order. */
export function radiologyNavFor(permissions: readonly string[] | undefined): RadiologyNavItem[] {
  const held = new Set(permissions ?? []);
  const may = (code: string) => held.has(code);
  return RADIOLOGY_NAV_ITEMS.filter((item) => item.allowed(may));
}

/** The item whose page the address belongs to: the longest matching address (the home only as itself). */
export function activeRadiologyKey(
  pathname: string,
  items: ReadonlyArray<{ key: string; href: string; alsoPaths?: readonly string[] }>,
): string | undefined {
  const path = pathname.replace(/\/+$/, '');
  let best: { key: string; length: number } | undefined;
  for (const item of items) {
    const targets = [item.href, ...(item.alsoPaths ?? [])];
    for (const target of targets) {
      const hit =
        target === RADIOLOGY_HOME_HREF
          ? path === target
          : path === target || path.startsWith(`${target}/`);
      if (hit && (!best || target.length > best.length)) {
        best = { key: item.key, length: target.length };
      }
    }
  }
  return best?.key;
}

/** The permission that marks an admin of the hospital (Super Admin and Admin): they keep the two-level menu. */
const HOSPITAL_ADMIN_PERMISSION = 'hospital.settings.read';

/**
 * Super Admin and Admin keep two levels (the hospital menu, then the Radiology menu inside Radiology). Every other role
 * gets ONE sidebar with its own Radiology items directly, so a technician never starts on an empty hospital page.
 */
export function radiologyMenuIsFlat(permissions: readonly string[] | undefined): boolean {
  return !(permissions ?? []).includes(HOSPITAL_ADMIN_PERMISSION);
}

/** The page a person who works in Radiology only starts on: the first working page (not the overview). */
export function radiologyStartHref(permissions: readonly string[] | undefined): string {
  const first = radiologyNavFor(permissions).find((item) => item.key !== 'dashboard');
  return first?.href ?? RADIOLOGY_HOME_HREF;
}
