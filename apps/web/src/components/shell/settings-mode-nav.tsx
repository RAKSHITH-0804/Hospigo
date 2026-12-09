'use client';

import { ArrowLeft, Settings } from 'lucide-react';
import Link from 'next/link';
import { Tooltip } from '@/components/ui/tooltip';
import { staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';

export type SettingsNavGroup = { label: string; items: { href: string; label: string }[] };

/**
 * The sidebar INSIDE Settings ("Settings mode"): a way back to the workspace, then the sections this person may open
 * under their group labels. The list is the same one the Settings home shows; the API still decides what may be saved.
 */
export function SettingsModeNav({
  groups,
  pathname,
  collapsed,
  homeHref,
  onNavigate,
}: {
  groups: SettingsNavGroup[];
  pathname: string;
  collapsed: boolean;
  homeHref: string;
  onNavigate?: () => void;
}) {
  const back = staffCopy.nav.settingsBack;
  return (
    <nav className="shell-nav" aria-label={staffCopy.nav.settingsMenuLabel} data-mode="settings">
      <div className="shell-nav-group">
        <Link
          href={homeHref}
          onClick={onNavigate}
          aria-label={collapsed ? back : undefined}
          className={cn('shell-nav-link', collapsed ? 'shell-nav-link-icon' : 'shell-nav-back')}
        >
          <ArrowLeft aria-hidden="true" className="shell-menu-icon" />
          {collapsed ? null : <span className="shell-nav-label">{back}</span>}
        </Link>
      </div>
      {groups.map((group) => (
        <div key={group.label} className="shell-nav-group">
          <p className={cn('shell-nav-group-label', collapsed && 'visually-hidden')}>
            {group.label}
          </p>
          {group.items.map((item) => {
            const current = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const link = (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-label={collapsed ? item.label : undefined}
                aria-current={current ? 'page' : undefined}
                className={collapsed ? 'shell-nav-link shell-nav-link-icon' : 'shell-nav-sublink'}
              >
                <Settings aria-hidden="true" className="shell-menu-icon" />
                {collapsed ? null : <span className="shell-nav-label">{item.label}</span>}
              </Link>
            );
            return collapsed ? (
              <Tooltip key={item.href} content={item.label} side="right">
                {link}
              </Tooltip>
            ) : (
              link
            );
          })}
        </div>
      ))}
    </nav>
  );
}
