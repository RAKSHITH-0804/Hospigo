import { PHARMACY_PERMISSION as P } from '@/config/pharmacy-permissions';
import { COUNTER_HREF } from '@/lib/pharmacy/billing-links';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';

/**
 * The Pharmacy sub-menu of the sidebar: ONE list drives the menu, the page that opens for ?tab=, and which items a
 * role sees. An item shows only when the person holds a permission that opens it (the API still decides every call).
 * Old URLs keep working: every item is the Pharmacy home, a ?tab= link of the same page, or the counter.
 */
export type PharmacyNavGroupKey = 'main' | 'sell' | 'stock' | 'lists' | 'money' | 'reports';

export type PharmacyNavItem = {
  /** Key of the copy (staffCopy.pharmacy.nav.items) and, for a list, the ?tab= value. */
  key: string;
  group: PharmacyNavGroupKey;
  href: string;
  /** The ?tab= value this item opens; none for the home and the counter. */
  tab?: string;
  /** Shows the number of prescriptions waiting. */
  badge?: 'rx';
  /** Other path prefixes that belong to this item (a bill, a purchase order, an upload page ...). */
  alsoPaths?: readonly string[];
  allowed: (may: (code: string) => boolean) => boolean;
};

export const PHARMACY_HOME_HREF = '/app/pharmacy';

const SECTION_PERMISSIONS: readonly string[] = Object.values(P).filter((c) => c !== P.stockCheck);

export const PHARMACY_NAV_ITEMS: readonly PharmacyNavItem[] = [
  {
    key: 'dashboard',
    group: 'main',
    href: PHARMACY_HOME_HREF,
    allowed: (may) => SECTION_PERMISSIONS.some(may),
  },
  {
    key: 'inbox',
    group: 'sell',
    tab: 'inbox',
    href: pharmacyTabHref('inbox'),
    badge: 'rx',
    alsoPaths: ['/app/pharmacy/prescriptions'],
    allowed: (may) => may(P.inboxRead) || may(P.prescriptionsPrint),
  },
  {
    key: 'newSale',
    group: 'sell',
    href: COUNTER_HREF,
    allowed: (may) => may(P.salesWrite) || may(P.dispenseWrite),
  },
  {
    key: 'bills',
    group: 'sell',
    tab: 'bills',
    href: pharmacyTabHref('bills'),
    alsoPaths: ['/app/pharmacy/bills'],
    allowed: (may) => may(P.salesRead) || may(P.salesWrite) || may(P.dispenseWrite),
  },
  {
    key: 'returns',
    group: 'sell',
    tab: 'returns',
    href: pharmacyTabHref('returns'),
    alsoPaths: ['/app/pharmacy/returns'],
    // Returns are started from a bill; the list is for the person who approves them (the Pharmacy Admin).
    allowed: (may) => may(P.returnsApprove),
  },
  {
    key: 'stock',
    group: 'stock',
    tab: 'stock',
    href: pharmacyTabHref('stock'),
    allowed: (may) => may(P.stockRead),
  },
  {
    key: 'opening',
    group: 'stock',
    tab: 'opening',
    href: pharmacyTabHref('opening'),
    allowed: (may) => may(P.stockReceive),
  },
  {
    key: 'orders',
    group: 'stock',
    tab: 'orders',
    href: pharmacyTabHref('orders'),
    alsoPaths: ['/app/pharmacy/purchase-orders'],
    allowed: (may) => may(P.stockReceive),
  },
  {
    key: 'transfers',
    group: 'stock',
    tab: 'transfers',
    href: pharmacyTabHref('transfers'),
    allowed: (may) => may(P.stockAdjust),
  },
  {
    key: 'changes',
    group: 'stock',
    tab: 'changes',
    href: pharmacyTabHref('changes'),
    allowed: (may) => may(P.stockWriteoff) || may(P.stockAdjust),
  },
  {
    key: 'department',
    group: 'stock',
    tab: 'department',
    href: pharmacyTabHref('department'),
    allowed: (may) => may(P.salesRead),
  },
  {
    key: 'medicines',
    group: 'lists',
    tab: 'medicines',
    href: pharmacyTabHref('medicines'),
    alsoPaths: ['/app/pharmacy/upload'],
    allowed: (may) => may(P.mastersRead),
  },
  {
    key: 'suppliers',
    group: 'lists',
    tab: 'suppliers',
    href: pharmacyTabHref('suppliers'),
    allowed: (may) => may(P.mastersRead),
  },
  {
    key: 'customers',
    group: 'lists',
    tab: 'customers',
    href: pharmacyTabHref('customers'),
    allowed: (may) => may(P.customersRead),
  },
  {
    key: 'offers',
    group: 'lists',
    tab: 'offers',
    href: pharmacyTabHref('offers'),
    allowed: (may) => may(P.offersManage),
  },
  {
    key: 'dues',
    group: 'money',
    tab: 'dues',
    href: pharmacyTabHref('dues'),
    alsoPaths: ['/app/pharmacy/dues'],
    allowed: (may) => may(P.creditSettle) || may(P.salesRead),
  },
  {
    key: 'reports',
    group: 'reports',
    tab: 'reports',
    href: pharmacyTabHref('reports'),
    allowed: (may) => may(P.reportsRead),
  },
];

export type PharmacyNavGroup = { group: PharmacyNavGroupKey; items: PharmacyNavItem[] };

const GROUP_ORDER: readonly PharmacyNavGroupKey[] = [
  'main',
  'sell',
  'stock',
  'lists',
  'money',
  'reports',
];

/** The items this person may open, in menu order, grouped (a group with no item is left out). */
export function pharmacyNavFor(permissions: readonly string[] | undefined): PharmacyNavGroup[] {
  const held = new Set(permissions ?? []);
  const may = (code: string) => held.has(code);
  return GROUP_ORDER.map((group) => ({
    group,
    items: PHARMACY_NAV_ITEMS.filter((i) => i.group === group && i.allowed(may)),
  })).filter((g) => g.items.length > 0);
}

/** The ?tab= values this person may open, in menu order. */
export function allowedPharmacyTabs(permissions: readonly string[] | undefined): string[] {
  return pharmacyNavFor(permissions)
    .flatMap((g) => g.items)
    .flatMap((i) => (i.tab ? [i.tab] : []));
}
