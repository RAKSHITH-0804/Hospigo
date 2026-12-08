/**
 * The sections of the Pharmacy page grouped for the tab bar. A section not listed here goes last without a group label.
 * The order here is the order on the screen. The counter is a page of its own, not a tab.
 */
export const PHARMACY_TAB_GROUPS: ReadonlyArray<{ group: string; tabs: readonly string[] }> = [
  { group: 'sell', tabs: ['inbox', 'bills'] },
  { group: 'stock', tabs: ['stock', 'opening', 'orders', 'transfers', 'changes'] },
  { group: 'lists', tabs: ['medicines', 'suppliers', 'customers', 'offers'] },
  { group: 'money', tabs: ['dues', 'returns', 'shifts', 'department', 'reports'] },
  { group: 'admin', tabs: ['settings'] },
];

export const groupOfTab = (tab: string): string | undefined =>
  PHARMACY_TAB_GROUPS.find((g) => g.tabs.includes(tab))?.group;

/** The tabs in screen order (grouped), each with its group. Tabs of an unknown kind keep their place at the end. */
export function orderTabs<T extends { value: string }>(
  tabs: readonly T[],
): Array<T & { group?: string }> {
  const rank = (v: string) => {
    let i = 0;
    for (const g of PHARMACY_TAB_GROUPS) {
      const at = g.tabs.indexOf(v);
      if (at >= 0) return i + at;
      i += g.tabs.length;
    }
    return i + 1;
  };
  return [...tabs]
    .map((t) => ({ ...t, group: groupOfTab(t.value) }))
    .sort((a, b) => rank(a.value) - rank(b.value));
}
