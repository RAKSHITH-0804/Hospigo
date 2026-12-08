'use client';

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { NavIcon } from '@/components/shell/nav-icon';
import { patientsApi } from '@/lib/patients/client';
import { staffCopy } from '@/config/staff-copy';
import type { ShellNavItem, ShellSubItem } from '@/config/modules';
import { cn } from '@/lib/utils';

const copy = staffCopy.pharmacy.nav;
const OPEN_COUNT_ROUTE = '/api/staff/pharmacy/prescriptions/open-count';

/** Which sub-item is the current page: the tab of the address, or a path of its own, or the module home. */
export function currentSubItem(
  item: ShellNavItem,
  pathname: string,
  tab: string | null,
): ShellSubItem | undefined {
  const all = (item.children ?? []).flatMap((g) => g.items);
  const inside = pathname === item.href || pathname.startsWith(`${item.href}/`);
  if (!inside) return undefined;
  if (pathname === item.href) {
    // /app/pharmacy?tab=x is the list x; without a tab it is the dashboard
    return tab ? all.find((i) => i.tab === tab) : all.find((i) => i.href === item.href);
  }
  return all
    .filter((i) => i.href !== item.href)
    .find((i) => {
      const path = i.href.split('?')[0]!;
      return (
        pathname === path ||
        pathname.startsWith(`${path}/`) ||
        (i.alsoPaths ?? []).some((p) => pathname === p || pathname.startsWith(`${p}/`))
      );
    });
}

/**
 * The number of prescriptions waiting, in a red badge. It is asked for AFTER the page shell has painted (a client effect),
 * never blocks the page, and shows nothing if the answer fails or is zero.
 */
export function RxOpenBadge() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void patientsApi<{ count: number }>(OPEN_COUNT_ROUTE, { signal: controller.signal }).then(
      (result) => {
        if (!controller.signal.aborted && result.ok && Number.isFinite(result.data.count)) {
          setCount(result.data.count);
        }
      },
    );
    return () => controller.abort();
  }, []);
  if (count <= 0) return null;
  return (
    <span className="count-badge" aria-label={copy.rxBadge.replace('{count}', String(count))}>
      {count}
    </span>
  );
}

/** An expandable entry of the sidebar with indented items under small group labels (the Pharmacy). */
export function NavSubMenu({ item, onNavigate }: { item: ShellNavItem; onNavigate?: () => void }) {
  const pathname = usePathname() ?? '';
  const tab = useSearchParams()?.get('tab') ?? null;
  const panelId = useId();
  const inside = pathname === item.href || pathname.startsWith(`${item.href}/`);
  const [open, setOpen] = useState(inside);
  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);
  const current = currentSubItem(item, pathname, tab);

  return (
    <div className="shell-nav-parent-wrap">
      <button
        type="button"
        className="shell-nav-link shell-nav-parent"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? copy.collapse : copy.expand}
        data-current={inside ? 'true' : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <NavIcon name={item.icon} />
        <span className="shell-nav-label">{item.label}</span>
        <ChevronDown className={cn('shell-nav-chevron', open && 'is-open')} aria-hidden="true" />
      </button>
      {open ? (
        <div id={panelId} className="shell-nav-sub" role="group" aria-label={copy.subMenuLabel}>
          {(item.children ?? []).map((group, index) => (
            <div key={group.label || `g${index}`} className="shell-nav-sub-group">
              {group.label ? <p className="shell-nav-sub-label">{group.label}</p> : null}
              {group.items.map((sub) => (
                <Link
                  key={sub.href}
                  href={sub.href}
                  onClick={onNavigate}
                  aria-current={current?.href === sub.href ? 'page' : undefined}
                  className="shell-nav-sublink"
                >
                  <span className="shell-nav-label">{sub.label}</span>
                  {sub.badge === 'rx' ? <RxOpenBadge /> : null}
                </Link>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
