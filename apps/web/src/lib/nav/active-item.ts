/**
 * Which sidebar item is the current one. ONE pure function per menu, so exactly one item is active (or none when the
 * address belongs to no item). Tested by a table of addresses (active-item.spec.ts).
 */

export type MainNavTarget = { href: string; match?: string };

/** The HQ home is the hospitals list: besides itself it owns only the hospital pages, never the other /admin pages. */
const HQ_HOME = '/admin';
const HQ_HOME_OWNS = `${HQ_HOME}/hospitals`;

/** The main menu: the item with the longest address that is the page itself or a parent of it ("/app" only as itself). */
export function activeMainHref(
  pathname: string,
  items: readonly MainNavTarget[],
): string | undefined {
  const path = pathname.replace(/\/+$/, '') || '/app';
  let best: string | undefined;
  let bestLength = -1;
  for (const { href, match } of items) {
    const own = match ?? href;
    const parent = own === HQ_HOME ? HQ_HOME_OWNS : own;
    const hit =
      own === '/app'
        ? path === '/app'
        : path === own || path === parent || path.startsWith(`${parent}/`);
    if (hit && own.length > bestLength) {
      best = href;
      bestLength = own.length;
    }
  }
  return best;
}

/**
 * The current page among the pages listed under a main menu item: the longest address that is the page itself or a
 * parent of it. A child that is the section's own root counts only as itself (else it would match every page).
 */
export function activeChildHref(
  pathname: string,
  parent: MainNavTarget,
  children: readonly { href: string; ownsRecords?: boolean }[],
  /** The ?tab= value of the address, for sections whose pages are tabs of one page. */
  tab?: string | null,
): string | undefined {
  const path = pathname.replace(/\/+$/, '');
  const root = parent.match ?? parent.href;
  if (tab) {
    const onTab = children.find((child) => child.href === `${path}?tab=${tab}`);
    if (onTab) return onTab.href;
  }
  let best: string | undefined;
  for (const { href } of children) {
    const hit = path === href || (href !== root && path.startsWith(`${href}/`));
    if (hit && href.length > (best?.length ?? -1)) {
      best = href;
    }
  }
  // a record page that no other page claims belongs to the list it was opened from
  return (
    best ?? children.find((child) => child.ownsRecords && path.startsWith(`${child.href}/`))?.href
  );
}

export type PharmacyNavTarget = {
  key: string;
  href: string;
  /** The ?tab= value this item opens. */
  tab?: string;
  /** Other path prefixes that belong to this item. */
  alsoPaths?: readonly string[];
};

const PHARMACY_HOME = '/app/pharmacy';

/** Pages that belong to a Pharmacy item by path; the first key that the person has wins (a return belongs to Returns, else Bills). */
const PATH_OWNERS: ReadonlyArray<{ prefix: string; keys: readonly string[] }> = [
  { prefix: '/app/pharmacy/counter', keys: ['newSale'] },
  { prefix: '/app/pharmacy/prescriptions', keys: ['inbox'] },
  { prefix: '/app/pharmacy/bills', keys: ['bills'] },
  { prefix: '/app/pharmacy/returns', keys: ['returns', 'bills'] },
  { prefix: '/app/pharmacy/purchase-orders', keys: ['orders'] },
  { prefix: '/app/pharmacy/dues', keys: ['dues'] },
  { prefix: '/app/pharmacy/upload', keys: ['medicines'] },
];

/** The Pharmacy menu: the tab of the address, a page of its own, or the dashboard. */
export function activePharmacyKey(
  pathname: string,
  tab: string | null,
  items: readonly PharmacyNavTarget[],
): string | undefined {
  const path = pathname.replace(/\/+$/, '');
  const has = (key: string) => items.some((i) => i.key === key);
  if (path === PHARMACY_HOME) {
    if (tab) return items.find((i) => i.tab === tab)?.key;
    return has('dashboard') ? 'dashboard' : undefined;
  }
  for (const owner of PATH_OWNERS) {
    if (path === owner.prefix || path.startsWith(`${owner.prefix}/`)) {
      return owner.keys.find(has);
    }
  }
  // any other page of an item (an alsoPaths entry)
  return items.find((i) => (i.alsoPaths ?? []).some((p) => path === p || path.startsWith(`${p}/`)))
    ?.key;
}

/** True inside the Pharmacy pages (the counter included); the Pharmacy settings live in Settings and are NOT Pharmacy. */
export function isPharmacyPath(pathname: string): boolean {
  return pathname === PHARMACY_HOME || pathname.startsWith(`${PHARMACY_HOME}/`);
}

const RADIOLOGY_HOME = '/app/radiology';

/** True inside the Radiology pages; the Radiology settings live in Settings and are NOT Radiology. */
export function isRadiologyPath(pathname: string): boolean {
  return pathname === RADIOLOGY_HOME || pathname.startsWith(`${RADIOLOGY_HOME}/`);
}
