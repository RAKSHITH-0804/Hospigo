'use client';

import {
  ArrowLeft,
  BarChart3,
  ClipboardList,
  FileText,
  LayoutGrid,
  ScanLine,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { Tooltip } from '@/components/ui/tooltip';
import { activeRadiologyKey } from '@/config/radiology-nav';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.radiology.nav;

export type RadiologyNavEntry = {
  key: string;
  href: string;
  label: string;
  alsoPaths?: readonly string[];
};

/** One small icon per item, used by the icon-only sidebar and in front of each label. */
const ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutGrid,
  orders: ScanLine,
  worklist: ClipboardList,
  reports: FileText,
  totals: BarChart3,
};

/**
 * The sidebar INSIDE Radiology ("Radiology mode"): a way back to the hospital menu (hidden for a person who works
 * in Radiology only), then the Radiology pages. The same nav element stays mounted while a person moves between
 * Radiology pages, and the current item is scrolled into view when it is out of sight.
 */
export function RadiologyModeNav({
  items,
  pathname,
  collapsed,
  showHospitalLink,
  hospitalHref,
  onNavigate,
}: {
  items: RadiologyNavEntry[];
  pathname: string;
  collapsed: boolean;
  showHospitalLink: boolean;
  hospitalHref: string;
  onNavigate?: () => void;
}) {
  const activeKey = activeRadiologyKey(pathname, items);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    // jsdom has no scrollIntoView; a browser scrolls only when the item is out of sight
    ref.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView?.({
      block: 'nearest',
    });
  }, [pathname]);

  return (
    <nav ref={ref} className="shell-nav" aria-label={copy.subMenuLabel} data-mode="radiology">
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
      <div className="shell-nav-group">
        {items.map((item) => {
          const current = item.key === activeKey;
          const Icon = ICONS[item.key] ?? ScanLine;
          if (collapsed) {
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
              <Icon aria-hidden="true" className="shell-menu-icon" />
              <span className="shell-nav-label">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
