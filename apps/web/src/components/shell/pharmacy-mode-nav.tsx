'use client';

import { oneIfOne } from '@/lib/pharmacy/plural';
import {
  ArrowLeft,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  ClipboardCheck,
  ClipboardList,
  LayoutDashboard,
  Pill,
  PackagePlus,
  Receipt,
  ShoppingCart,
  Tag,
  Truck,
  Undo2,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Tooltip } from '@/components/ui/tooltip';
import { staffCopy } from '@/config/staff-copy';
import type { ShellSubGroup } from '@/config/modules';
import { activePharmacyKey } from '@/lib/nav/active-item';
import { patientsApi } from '@/lib/patients/client';
import { cn } from '@/lib/utils';

const copy = staffCopy.pharmacy.nav;
const OPEN_COUNT_ROUTE = '/api/staff/pharmacy/prescriptions/open-count';
/** How often the red count on Prescriptions is asked for again (milliseconds). */
const RX_BADGE_REFRESH_MS = 60_000;

/** One small icon per item, used only by the icon-only sidebar. */
const ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  inbox: ClipboardList,
  newSale: ShoppingCart,
  bills: Receipt,
  returns: Undo2,
  stock: Boxes,
  opening: PackagePlus,
  orders: Truck,
  transfers: ArrowLeftRight,
  changes: Wrench,
  department: ClipboardCheck,
  medicines: Pill,
  suppliers: Truck,
  customers: Users,
  offers: Tag,
  dues: Wallet,
  reports: BarChart3,
};

/**
 * The number of prescriptions waiting, in a red badge. It is asked for AFTER the page shell has painted (a client effect),
 * never blocks the page, and shows nothing if the answer fails or is zero.
 */
export function RxOpenBadge() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let controller = new AbortController();
    const load = () => {
      controller.abort();
      controller = new AbortController();
      const mine = controller;
      void patientsApi<{ count: number }>(OPEN_COUNT_ROUTE, { signal: mine.signal }).then(
        (result) => {
          if (!mine.signal.aborted && result.ok && Number.isFinite(result.data.count)) {
            setCount(result.data.count);
          }
        },
      );
    };
    load();
    // the count follows the dashboard: asked again every minute and whenever the window comes back into view
    const timer = window.setInterval(load, RX_BADGE_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  if (count <= 0) return null;
  return (
    <span
      className="count-badge"
      aria-label={oneIfOne(copy.rxBadge.replace('{count}', String(count)), count)}
    >
      {count}
    </span>
  );
}

/**
 * The sidebar INSIDE the Pharmacy ("Pharmacy mode"): a way back to the hospital menu (hidden for a person who works in the
 * Pharmacy only), then the Pharmacy items under their small labels. The same nav element stays mounted while a person moves
 * between Pharmacy pages, so the scroll position is kept; the current item is scrolled into view when it is out of sight.
 */
export function PharmacyModeNav({
  groups,
  pathname,
  collapsed,
  showHospitalLink,
  hospitalHref,
  onNavigate,
}: {
  groups: ShellSubGroup[];
  pathname: string;
  collapsed: boolean;
  showHospitalLink: boolean;
  hospitalHref: string;
  onNavigate?: () => void;
}) {
  const tab = useSearchParams()?.get('tab') ?? null;
  const flat = groups.flatMap((g) => g.items);
  const activeKey = activePharmacyKey(pathname, tab, flat);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-current="page"]');
    // jsdom has no scrollIntoView; a browser scrolls only when the item is out of sight
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [pathname, tab]);

  return (
    <nav ref={ref} className="shell-nav" aria-label={copy.subMenuLabel} data-mode="pharmacy">
      {showHospitalLink ? (
        <div className="shell-nav-group">
          {collapsed ? (
            <Tooltip content={copy.hospitalMenu} side="right">
              <Link
                href={hospitalHref}
                onClick={onNavigate}
                aria-label={copy.hospitalMenu}
                className="shell-nav-link shell-nav-link-icon"
                data-testid="hospital-menu-link"
              >
                <ArrowLeft aria-hidden="true" className="shell-menu-icon" />
              </Link>
            </Tooltip>
          ) : (
            <Link
              href={hospitalHref}
              onClick={onNavigate}
              className="shell-nav-link shell-nav-back"
              data-testid="hospital-menu-link"
            >
              <ArrowLeft aria-hidden="true" className="shell-menu-icon" />
              <span className="shell-nav-label">{copy.hospitalMenu}</span>
            </Link>
          )}
        </div>
      ) : null}
      {groups.map((group, index) => (
        <div key={group.label || `g${index}`} className="shell-nav-group">
          {group.label ? (
            <p className={cn('shell-nav-group-label', collapsed && 'visually-hidden')}>
              {group.label}
            </p>
          ) : null}
          {group.items.map((item) => {
            const current = item.key === activeKey;
            if (collapsed) {
              const Icon = ICONS[item.key] ?? Pill;
              return (
                <Tooltip key={item.href} content={item.label} side="right">
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-label={item.label}
                    aria-current={current ? 'page' : undefined}
                    className="shell-nav-link shell-nav-link-icon"
                  >
                    <Icon aria-hidden="true" className="shell-menu-icon" />
                  </Link>
                </Tooltip>
              );
            }
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={current ? 'page' : undefined}
                className="shell-nav-sublink"
              >
                {(() => {
                  const Icon = ICONS[item.key] ?? Pill;
                  return <Icon aria-hidden="true" className="shell-menu-icon" />;
                })()}
                <span className="shell-nav-label">{item.label}</span>
                {item.badge === 'rx' ? <RxOpenBadge /> : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
