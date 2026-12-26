'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Building2, PanelLeft } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BackButton } from '@/components/shell/back-button';
import { NavHistoryProvider } from '@/lib/nav/nav-history';
import { BranchChip } from '@/components/shell/branch-chip';
import { BranchSwitcher } from '@/components/shell/branch-switcher';
import { BranchSync } from '@/components/shell/branch-sync';
import { PendingLeaveBadge } from '@/components/opd/pending-leave';
import { ReportNoticesBadge } from '@/components/radiology/report-notices';
import { NavIcon } from '@/components/shell/nav-icon';
import { TopbarCrumbs } from '@/components/shell/topbar-crumbs';
import { SettingsModeNav, type SettingsNavGroup } from '@/components/shell/settings-mode-nav';
import { PharmacyModeNav } from '@/components/shell/pharmacy-mode-nav';
import { RadiologyModeNav, type RadiologyNavEntry } from '@/components/shell/radiology-mode-nav';
import { PoweredBy } from '@/components/shell/powered-by';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { PendingBadge } from '@/components/opd/pending-approvals';
import { UserMenu } from '@/components/shell/user-menu';
import type { Crumb } from '@/components/ui/breadcrumb';
import { Drawer } from '@/components/ui/drawer';
import { Kbd } from '@/components/ui/kbd';
import { Tooltip } from '@/components/ui/tooltip';
import { BILLING_HREF, OPD_REFUNDS_OUTSIDE_BILLING_HREF } from '@/config/billing';
import { RAIL_SCREEN_QUERY, WIDE_SCREEN_QUERY } from '@/config/layout';
import { staffCopy } from '@/config/staff-copy';
import { AuthGuard } from '@/lib/auth-guard';
import { cn } from '@/lib/utils';
import {
  activeChildHref,
  activeMainHref,
  isPharmacyPath,
  isRadiologyPath,
} from '@/lib/nav/active-item';
import type { ShellNavItem, ShellSubGroup } from '@/config/modules';

export type ShellNavGroup = {
  label: string;
  items: ShellNavItem[];
};

function matchNavItem(items: ShellNavItem[], pathname: string): ShellNavItem | undefined {
  return items
    .filter((item) => {
      const own = item.match ?? item.href;
      return pathname === own || pathname.startsWith(`${own}/`);
    })
    .sort((a, b) => (b.match ?? b.href).length - (a.match ?? a.href).length)[0];
}

/** The design's menu groups: WORKSPACE, MODULES, MANAGE (by the item icon; anything else stays in WORKSPACE). */
function groupItems(items: ShellNavItem[]): ShellNavGroup[] {
  const labels = staffCopy.nav.groups;
  const modules = new Set(['ipd', 'pharmacy', 'lab']);
  const manage = new Set(['administration', 'activity', 'settings']);
  const out: ShellNavGroup[] = [
    {
      label: labels.workspace,
      items: items.filter((i) => !modules.has(i.icon ?? '') && !manage.has(i.icon ?? '')),
    },
    { label: labels.modules, items: items.filter((i) => modules.has(i.icon ?? '')) },
    { label: labels.manage, items: items.filter((i) => manage.has(i.icon ?? '')) },
  ];
  return out.filter((g) => g.items.length > 0);
}

function flattenGroups(groups: ShellNavGroup[]): ShellNavItem[] {
  return groups.flatMap((g) => g.items);
}

function readCollapsedPreference(): boolean {
  try {
    const raw = window.localStorage.getItem(staffCopy.shell.collapsedStorageKey);
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

function writeCollapsedPreference(collapsed: boolean): void {
  try {
    window.localStorage.setItem(staffCopy.shell.collapsedStorageKey, collapsed ? '1' : '0');
  } catch {
    // Ignore quota / private mode.
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

function NavLinks({
  groups,
  pathname,
  collapsed,
  onNavigate,
  pharmacyGroups,
  radiologyItems,
  settingsGroups,
  showHospitalMenuLink,
}: {
  groups: ShellNavGroup[];
  pathname: string;
  collapsed: boolean;
  onNavigate?: () => void;
  /** The Pharmacy menu; inside the Pharmacy the sidebar shows only this (Pharmacy mode). */
  pharmacyGroups?: ShellSubGroup[];
  /** The Radiology menu; inside Radiology the sidebar shows only this (Radiology mode). */
  radiologyItems?: RadiologyNavEntry[];
  settingsGroups?: SettingsNavGroup[];
  showHospitalMenuLink?: boolean;
}) {
  const flat = flattenGroups(groups);
  const activeHref = activeMainHref(pathname, flat);
  const ref = useRef<HTMLElement>(null);
  const pharmacyMode = isPharmacyPath(pathname) && !!pharmacyGroups && pharmacyGroups.length > 0;
  const radiologyMode = isRadiologyPath(pathname) && !!radiologyItems && radiologyItems.length > 0;

  useEffect(() => {
    if (pharmacyMode || radiologyMode) return;
    // jsdom has no scrollIntoView; a browser scrolls only when the item is out of sight
    ref.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView?.({
      block: 'nearest',
    });
  }, [pathname, pharmacyMode, radiologyMode]);

  if (
    !pharmacyMode &&
    !radiologyMode &&
    settingsGroups &&
    settingsGroups.length > 0 &&
    pathname.startsWith('/app/settings/')
  ) {
    return (
      <SettingsModeNav
        groups={settingsGroups}
        pathname={pathname}
        collapsed={collapsed}
        homeHref={flat[0]?.href ?? '/app'}
        onNavigate={onNavigate}
      />
    );
  }

  if (radiologyMode) {
    return (
      <RadiologyModeNav
        items={radiologyItems!}
        pathname={pathname}
        collapsed={collapsed}
        showHospitalLink={showHospitalMenuLink !== false}
        hospitalHref={flat[0]?.href ?? '/app'}
        onNavigate={onNavigate}
      />
    );
  }

  if (pharmacyMode) {
    return (
      <PharmacyModeNav
        groups={pharmacyGroups!}
        pathname={pathname}
        collapsed={collapsed}
        showHospitalLink={showHospitalMenuLink !== false}
        hospitalHref={flat[0]?.href ?? '/app'}
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <nav ref={ref} className="shell-nav" aria-label={staffCopy.brand}>
      {groups.map((group, groupIndex) => {
        if (group.items.length === 0) {
          return null;
        }
        const showLabel = Boolean(group.label);
        return (
          <div key={showLabel ? group.label : `group-${groupIndex}`} className="shell-nav-group">
            {showLabel ? (
              <p className={cn('shell-nav-group-label', collapsed && 'visually-hidden')}>
                {group.label}
              </p>
            ) : null}
            {group.items.map((item) => {
              const isCurrent = activeHref === item.href;
              // the pages of the section are listed under it while the person is in it (never on the icon rail)
              const subPages =
                isCurrent && !collapsed && item.children && item.children.length > 1
                  ? item.children
                  : null;
              const currentChild = subPages ? activeChildHref(pathname, item, subPages) : undefined;
              const link = (
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={isCurrent ? (currentChild ? 'true' : 'page') : undefined}
                  aria-label={item.label}
                  className={cn('shell-nav-link', collapsed && 'shell-nav-link-icon')}
                >
                  <NavIcon name={item.icon} />
                  <span className={cn('shell-nav-label', collapsed && 'visually-hidden')}>
                    {item.label}
                  </span>
                  {item.href === BILLING_HREF || item.href === OPD_REFUNDS_OUTSIDE_BILLING_HREF ? (
                    <PendingBadge />
                  ) : null}
                  {item.href === '/app/opd' ? <ReportNoticesBadge /> : null}
                  {item.icon === 'administration' ? <PendingLeaveBadge /> : null}
                </Link>
              );
              if (collapsed) {
                return (
                  <Tooltip key={`${groupIndex}-${item.href}`} content={item.label} side="right">
                    {link}
                  </Tooltip>
                );
              }
              return (
                <span key={`${groupIndex}-${item.href}`}>
                  {link}
                  {subPages ? (
                    <span className="shell-nav-children" data-nav-children>
                      {subPages.map((child) => (
                        <Link
                          key={child.href}
                          href={child.href}
                          onClick={onNavigate}
                          aria-current={child.href === currentChild ? 'page' : undefined}
                          className="shell-nav-child"
                        >
                          <span className="shell-nav-child-mark" aria-hidden="true" />
                          <span className="shell-nav-label">{child.label}</span>
                        </Link>
                      ))}
                    </span>
                  ) : null}
                </span>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

export function AppShell({
  title,
  brandLabel,
  groups,
  items,
  branchName,
  activeBranchId,
  canSwitchBranch,
  userDisplayName,
  userEmail,
  roleCodes,
  hospitalName,
  workspaceHint,
  profileHref,
  userId,
  photoVersion,
  photoKind,
  extra,
  search,
  pharmacyGroups,
  radiologyItems,
  settingsGroups,
  pharmacyOnly = false,
  children,
}: {
  title: ReactNode;
  brandLabel?: string;
  groups?: ShellNavGroup[];
  items?: ShellNavItem[];
  branchName?: string | null;
  /** Branch this page was rendered for (stale-tab guard + focus re-check). */
  activeBranchId?: string | null;
  /** True only for hospital-wide users: shows the switcher instead of the read-only chip. */
  canSwitchBranch?: boolean;
  userDisplayName?: string;
  userEmail?: string;
  roleCodes?: string[];
  hospitalName?: string | null;
  /** The small line under the workspace name in the sidebar (the branch, or the HQ description). */
  workspaceHint?: string | null;
  /** Link to the doctor's own profile page (only given to people who have a doctor profile). */
  profileHref?: string | null;
  /** For the photo in the top-right chip (the initials stay without one). */
  userId?: string | null;
  photoVersion?: string | null;
  photoKind?: 'HOSPITAL' | 'HQ';
  /** Something for the top bar (for example the Indigo hospital switch). */
  extra?: ReactNode;
  /** The search box of the top bar (nothing is shown when there is none). */
  search?: ReactNode;
  /** The Pharmacy menu: inside the Pharmacy the sidebar shows only this (Pharmacy mode). */
  pharmacyGroups?: ShellSubGroup[];
  /** The Radiology menu: inside Radiology the sidebar shows only this (Radiology mode). */
  radiologyItems?: RadiologyNavEntry[];
  /** The Settings menu: inside Settings the sidebar shows only this (Settings mode). */
  settingsGroups?: SettingsNavGroup[];
  /** The person works in the Pharmacy only: there is no hospital menu to go back to. */
  pharmacyOnly?: boolean;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [collapseReady, setCollapseReady] = useState(false);
  // 768 to 1023 wide: the sidebar is always the icon rail (the person's own collapse choice applies from 1024)
  const [rail, setRail] = useState(false);
  const [modKey, setModKey] = useState<string>(staffCopy.shell.sidebarShortcutCtrl);
  const panelId = useId();
  const navId = useId();
  const pathname = usePathname() ?? '';
  const resolvedGroups: ShellNavGroup[] = groups?.length ? groups : groupItems(items ?? []);
  const brand = brandLabel ?? staffCopy.brand;
  const hospitalText = typeof title === 'string' ? title : '';

  useEffect(() => {
    setCollapsed(readCollapsedPreference());
    setCollapseReady(true);
    try {
      const platform = window.navigator.platform ?? '';
      setModKey(
        /Mac|iPhone|iPad|iPod/i.test(platform)
          ? staffCopy.shell.sidebarShortcutCmd
          : staffCopy.shell.sidebarShortcutCtrl,
      );
    } catch {
      setModKey(staffCopy.shell.sidebarShortcutCtrl);
    }
  }, []);

  // The drawer is for small screens only: when the screen grows wide, close it (it would otherwise
  // stay open and inert behind the fixed sidebar).
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return;
    }
    const query = window.matchMedia(WIDE_SCREEN_QUERY);
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setMenuOpen(false);
      }
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return;
    }
    const query = window.matchMedia(RAIL_SCREEN_QUERY);
    setRail(query.matches);
    const onChange = (event: MediaQueryListEvent) => setRail(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // browser autofill fires keydown events that carry no key
      if (typeof event.key !== 'string') return;
      const key = event.key.toLowerCase();
      if (key !== 'b' || !(event.ctrlKey || event.metaKey) || event.altKey) {
        return;
      }
      if (isTypingTarget(event.target)) {
        return;
      }
      event.preventDefault();
      setCollapsed((prev) => {
        const next = !prev;
        writeCollapsedPreference(next);
        return next;
      });
      setCollapseReady(true);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const flatItems = flattenGroups(resolvedGroups);
  // Settings has about twenty sections that all share one icon, so an icon rail cannot tell them apart: the
  // full sidebar stays on a tablet there.
  const settingsMode =
    !!settingsGroups &&
    settingsGroups.length > 0 &&
    pathname.startsWith('/app/settings/') &&
    !isPharmacyPath(pathname) &&
    !isRadiologyPath(pathname);
  const railActive = rail && !settingsMode;
  const currentItem = matchNavItem(flatItems, pathname);
  const homeHref = flatItems[0]?.href;
  const crumbs: Crumb[] = [];
  if (hospitalText) {
    const atHome = !currentItem || currentItem.href === homeHref;
    crumbs.push({ label: hospitalText, href: atHome ? undefined : homeHref });
  }
  if (currentItem && currentItem.href !== homeHref) {
    crumbs.push({ label: currentItem.label });
  }

  function closeMenu() {
    setMenuOpen(false);
  }

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      writeCollapsedPreference(next);
      return next;
    });
  }

  function renderSidebar(onNavigate?: () => void, options?: { allowCollapse?: boolean }) {
    const allowCollapse = options?.allowCollapse !== false;
    const showRail = allowCollapse && railActive;
    const collapsedHere = showRail || (allowCollapse && collapseReady && collapsed);
    const actionLabel = collapsedHere
      ? staffCopy.shell.expandSidebar
      : staffCopy.shell.collapseSidebar;
    const collapseControl =
      allowCollapse && !showRail ? (
        <Tooltip
          side="right"
          content={
            <span className="ui-tooltip-with-kbd">
              <span>{actionLabel}</span>
              <Kbd>
                {modKey} {staffCopy.shell.sidebarShortcutKey}
              </Kbd>
            </span>
          }
        >
          <button
            type="button"
            className="shell-collapse-button"
            aria-label={actionLabel}
            aria-expanded={!collapsedHere}
            aria-controls={navId}
            onClick={toggleCollapsed}
          >
            <PanelLeft aria-hidden="true" className="shell-menu-icon" />
          </button>
        </Tooltip>
      ) : null;

    return (
      <>
        <div
          className={cn('shell-sidebar-title', collapsedHere && 'is-collapsed')}
          aria-label={[brand, hospitalText].filter(Boolean).join(', ')}
        >
          <div className="shell-sidebar-title-row">
            <div className="shell-sidebar-title-brand">
              <span className="shell-brand-mark" aria-hidden="true">
                {staffCopy.brandMark}
              </span>
              <span
                className={cn(
                  'shell-brand-wordmark',
                  'whitespace-nowrap',
                  'shrink-0',
                  collapsedHere && 'visually-hidden',
                )}
              >
                {brand}
              </span>
            </div>
            {collapseControl}
          </div>
        </div>
        <div className="shell-sidebar-body" id={navId}>
          <NavLinks
            groups={resolvedGroups}
            pathname={pathname}
            collapsed={collapsedHere}
            onNavigate={onNavigate}
            pharmacyGroups={pharmacyGroups}
            radiologyItems={radiologyItems}
            settingsGroups={settingsGroups}
            showHospitalMenuLink={!pharmacyOnly}
          />
        </div>
        <div className="shell-sidebar-footer">
          {title ? renderContextCard(collapsedHere) : null}
          <PoweredBy collapsed={collapsedHere} />
        </div>
      </>
    );
  }

  /** The hospital and branch the person works in, at the foot of the sidebar (from the session). */
  function renderContextCard(collapsedHere: boolean) {
    const tip = [hospitalText || String(title), workspaceHint].filter(Boolean).join(' · ');
    return (
      <Tooltip
        className="shell-brand-hospital-tip"
        content={tip}
        side={collapsedHere ? 'right' : 'bottom'}
      >
        <span className={cn('shell-workspace', collapsedHere && 'is-collapsed')} tabIndex={0}>
          <Building2 aria-hidden="true" className="shell-workspace-icon" />
          {collapsedHere ? (
            <span className="visually-hidden">{title}</span>
          ) : (
            <span className="shell-workspace-text">
              <span className="shell-brand-hospital truncate">{title}</span>
              {workspaceHint ? <span className="shell-workspace-hint">{workspaceHint}</span> : null}
            </span>
          )}
        </span>
      </Tooltip>
    );
  }

  return (
    <AuthGuard>
      <NavHistoryProvider>
        <div className="shell-root">
          {activeBranchId ? <BranchSync activeBranchId={activeBranchId} /> : null}
          <a href={`#${staffCopy.mainLandmarkId}`} className="shell-skip-link">
            {staffCopy.skipToMain}
          </a>
          <aside
            className={cn(
              'shell-sidebar',
              (railActive || (collapseReady && collapsed)) && 'is-collapsed',
            )}
            data-testid="shell-sidebar"
          >
            {renderSidebar(undefined, { allowCollapse: true })}
          </aside>

          {menuOpen ? (
            <Drawer label={brand} closeLabel={staffCopy.nav.closeMenu} onClose={closeMenu}>
              <div id={panelId} className="shell-drawer-panel">
                {renderSidebar(closeMenu, { allowCollapse: false })}
              </div>
            </Drawer>
          ) : null}

          <div className="shell-main-column">
            <header className="shell-topbar">
              <div className="shell-topbar-left">
                <button
                  type="button"
                  aria-label={staffCopy.nav.openMenu}
                  aria-expanded={menuOpen}
                  aria-controls={panelId}
                  className="shell-menu-button"
                  onClick={() => setMenuOpen(true)}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="shell-menu-icon"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M4 7h16M4 12h16M4 17h16" />
                  </svg>
                </button>
                <BackButton />
              </div>
              {hospitalText || branchName ? (
                <div className="shell-context" data-testid="shell-context">
                  <Building2 aria-hidden="true" className="shell-context-icon" />
                  <div className="shell-context-text">
                    {hospitalText ? (
                      <span className="shell-context-hospital">{hospitalText}</span>
                    ) : null}
                    {branchName ? (
                      canSwitchBranch && activeBranchId ? (
                        <BranchSwitcher activeBranchName={branchName} />
                      ) : (
                        <BranchChip name={branchName} />
                      )
                    ) : workspaceHint ? (
                      <span className="shell-context-hint">{workspaceHint}</span>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {search ? <div className="shell-topbar-search">{search}</div> : null}
              <div className="shell-topbar-right">
                {extra}
                <ThemeToggle />
                <NotificationBell />
                {userDisplayName && userEmail ? (
                  <UserMenu
                    displayName={userDisplayName}
                    email={userEmail}
                    roleCodes={roleCodes ?? []}
                    branchName={branchName}
                    hospitalName={hospitalName}
                    profileHref={profileHref}
                    userId={userId}
                    photoVersion={photoVersion}
                    photoKind={photoKind}
                  />
                ) : null}
              </div>
            </header>
            <main id={staffCopy.mainLandmarkId} className="shell-main">
              {crumbs.length > 0 ? (
                <div className="shell-crumbs no-print">
                  <TopbarCrumbs crumbs={crumbs} />
                </div>
              ) : null}
              {children}
            </main>
          </div>
        </div>
      </NavHistoryProvider>
    </AuthGuard>
  );
}

/** @deprecated Prefer BranchChip in the top bar. */
export function ActiveBranchLabel({ name }: { name: string }) {
  return <BranchChip name={name} />;
}

/** @deprecated Prefer BranchChip. */
export function BranchSwitcherPlaceholder() {
  return <BranchChip name="—" />;
}
