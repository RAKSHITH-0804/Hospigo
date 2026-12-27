import {
  BarChart3,
  Boxes,
  ClipboardList,
  FileText,
  Inbox,
  LayoutDashboard,
  ListChecks,
  Pill,
  Receipt,
  ShoppingCart,
  type LucideIcon,
} from 'lucide-react';
import type { ActionTile } from '@/components/ui/action-tiles';
import { pharmacyNavFor } from '@/config/pharmacy-nav';
import { radiologyNavFor } from '@/config/radiology-nav';
import { staffCopy } from '@/config/staff-copy';

/** The Pharmacy menu items that start a day's work, in the order of the tiles (eight at most). */
const PHARMACY_TILES: ReadonlyArray<[string, LucideIcon]> = [
  ['newSale', ShoppingCart],
  ['inbox', Inbox],
  ['bills', Receipt],
  ['stock', Boxes],
  ['orders', ClipboardList],
  ['medicines', Pill],
  ['reports', BarChart3],
  ['dashboard', LayoutDashboard],
];

const RADIOLOGY_TILES: ReadonlyArray<[string, LucideIcon]> = [
  ['worklist', ListChecks],
  ['reports', FileText],
  ['totals', BarChart3],
  ['dashboard', LayoutDashboard],
];

/**
 * The tiles of a person who works only in a module (a pharmacist, a technician), so the home page is
 * never blank. They come from the module's own menu, so they show exactly what the sidebar shows:
 * the same permissions, and only where the module is on for the branch. A module's home is named after
 * the module ("Pharmacy"), not "Dashboard".
 */
export function moduleLinksFor(
  permissions: readonly string[] | undefined,
  enabledModules: readonly string[],
): ActionTile[] {
  const tiles = (
    order: ReadonlyArray<[string, LucideIcon]>,
    allowed: ReadonlyArray<{ key: string; href: string }>,
    words: Record<string, string>,
    home: string,
    prefix: string,
  ): ActionTile[] =>
    order.flatMap(([key, Icon]) => {
      const item = allowed.find((i) => i.key === key);
      if (!item) return [];
      return [
        {
          key: `${prefix}-${key}`,
          href: item.href,
          label: key === 'dashboard' ? home : (words[key] ?? key),
          icon: <Icon aria-hidden="true" />,
        },
      ];
    });
  return [
    ...(enabledModules.includes('PHARMACY')
      ? tiles(
          PHARMACY_TILES,
          pharmacyNavFor(permissions).flatMap((g) => g.items),
          staffCopy.pharmacy.nav.items,
          staffCopy.nav.pharmacy,
          'pharmacy',
        )
      : []),
    ...(enabledModules.includes('RADIOLOGY')
      ? tiles(
          RADIOLOGY_TILES,
          radiologyNavFor(permissions),
          staffCopy.radiology.nav.items,
          staffCopy.radiology.nav.title,
          'radiology',
        )
      : []),
  ];
}
