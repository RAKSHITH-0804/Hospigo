/**
 * Which icon sits beside a page title, by address: the icons of the sidebar (components/shell/nav-icon.tsx).
 * The longest address that is the page itself or a parent of it wins; `exact` entries match only themselves.
 */
export type PageIconRule = { path: string; icon: string; exact?: boolean };

export const PAGE_ICON_RULES: readonly PageIconRule[] = [
  { path: '/app', icon: 'dashboard', exact: true },
  { path: '/app/patients', icon: 'profile' },
  { path: '/app/opd', icon: 'opd' },
  { path: '/app/ipd', icon: 'ipd' },
  { path: '/app/pharmacy', icon: 'pharmacy' },
  { path: '/app/radiology', icon: 'radiology' },
  { path: '/app/billing', icon: 'billing' },
  { path: '/app/investigations', icon: 'investigations' },
  { path: '/app/administration', icon: 'administration' },
  { path: '/app/settings', icon: 'settings' },
  { path: '/app/settings/pharmacy-profile', icon: 'pharmacy' },
  { path: '/app/settings/pharmacy-licences', icon: 'pharmacy' },
  { path: '/app/settings/pharmacy-numbering', icon: 'pharmacy' },
  { path: '/app/settings/pharmacy-rules', icon: 'pharmacy' },
  { path: '/app/settings/pharmacy-prescriptions', icon: 'pharmacy' },
  { path: '/app/settings/pharmacy-stock', icon: 'pharmacy' },
  { path: '/app/settings/pharmacy-orders', icon: 'pharmacy' },
  { path: '/app/settings/radiology-scans', icon: 'radiology' },
  { path: '/app/settings/radiology-consumables', icon: 'radiology' },
  { path: '/app/settings/radiology-options', icon: 'radiology' },
  { path: '/app/activity', icon: 'activity' },
  { path: '/app/profile', icon: 'profile' },
  { path: '/admin', icon: 'hospitals' },
  { path: '/admin/onboard', icon: 'onboard' },
  { path: '/admin/library', icon: 'library' },
  { path: '/admin/terminology', icon: 'terminology' },
  { path: '/admin/employees', icon: 'staff' },
  { path: '/admin/activity', icon: 'activity' },
  { path: '/admin/profile', icon: 'profile' },
];

export function pageIconFor(pathname: string): string | undefined {
  const path = pathname.replace(/\/+$/, '');
  let best: PageIconRule | undefined;
  for (const rule of PAGE_ICON_RULES) {
    const hit = path === rule.path || (!rule.exact && path.startsWith(`${rule.path}/`));
    if (hit && rule.path.length > (best?.path.length ?? -1)) {
      best = rule;
    }
  }
  return best?.icon;
}
