'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Building2, ChevronDown, ChevronRight, Menu as MenuLines } from 'lucide-react';
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BackButton } from '@/components/shell/back-button';
import { NavHistoryProvider } from '@/lib/nav/nav-history';
import { BranchChip } from '@/components/shell/branch-chip';
import { BranchSwitcher } from '@/components/shell/branch-switcher';
import { BranchSync } from '@/components/shell/branch-sync';
import { PendingLeaveBadge } from '@/components/opd/pending-leave';
import { ReportNoticesBadge } from '@/components/radiology/report-notices';
import { NavIcon } from '@/components/shell/nav-icon';
import { TopbarCrumbs } from '@/components/shell/topbar-crumbs';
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
import { fill } from '@/lib/opd/clinical-format';
import { cn } from '@/lib/utils';
import {
  activeChildHref,
  activeMainHref,
  isPharmacyPath,
  isRadiologyPath,
} from '@/lib/nav/active-item';
import { currentPageLabel } from '@/lib/nav/current-page';
import type { ShellNavItem, ShellSubGroup } from '@/config/modules';

export type ShellNavGroup = {
  label: string;
  items: ShellNavItem[];
};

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

type NavSectionProps = {
  item: ShellNavItem;
  /** The pages of the section, only when there is more than one. */
  pages: ShellNavItem['children'] | null;
  pathname: string;
  isCurrent: boolean;
  collapsed: boolean;
  /** What the person chose with the arrow; nothing until they do. */
  chosenOpen: boolean | undefined;
  onToggle: (open: boolean) => void;
  onNavigate?: () => void;
  /** The ?tab= value of the address. */
  tab?: string | null;
};

/** A section whose pages are tabs of one page needs the address's ?tab= to mark the current one. */
function NavSectionWithTab(props: NavSectionProps) {
  const tab = useSearchParams()?.get('tab') ?? null;
  return <NavSection {...props} tab={tab} />;
}

/** One menu entry: the link, and for a section with more than one page an arrow that lists them under it. */
function NavSection({
  item,
  pages,
  pathname,
  isCurrent,
  collapsed,
  chosenOpen,
  onToggle,
  onNavigate,
  tab,
}: NavSectionProps) {
  const listId = useId();
  // never on the icon rail
  const open = !!pages && !collapsed && (chosenOpen ?? isCurrent);
  const currentChild =
    open && pages && isCurrent ? activeChildHref(pathname, item, pages, tab) : undefined;
  const link = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={isCurrent ? (currentChild ? 'true' : 'page') : undefined}
      aria-label={item.label}
      className={cn(
        'shell-nav-link',
        collapsed && 'shell-nav-link-icon',
        !!pages && !collapsed && 'shell-nav-link-parent',
        open && 'is-open',
      )}
    >
      <NavIcon name={item.icon} />
      <span className={cn('shell-nav-label', collapsed && 'visually-hidden')}>{item.label}</span>
      {item.href === BILLING_HREF || item.href === OPD_REFUNDS_OUTSIDE_BILLING_HREF ? (
        <PendingBadge />
      ) : null}
      {item.href === '/app/opd' ? <ReportNoticesBadge /> : null}
      {item.icon === 'administration' ? <PendingLeaveBadge /> : null}
    </Link>
  );
  if (collapsed) {
    return (
      <Tooltip content={item.label} side="right">
        {link}
      </Tooltip>
    );
  }
  if (!pages) return link;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div className="shell-nav-section">
      <div className="shell-nav-row">
        {link}
        <button
          type="button"
          className="shell-nav-toggle"
          aria-label={fill(staffCopy.shell.sectionPages, { name: item.label })}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => onToggle(!open)}
        >
          <Chevron aria-hidden="true" className="shell-nav-chevron" />
        </button>
      </div>
      {open ? (
        <span id={listId} className="shell-nav-children" data-nav-children>
          {pages.map((child) => (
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
    </div>
  );
}

function NavLinks({
  groups,
  pathname,
  collapsed,
  onNavigate,
  pharmacyGroups,
  radiologyItems,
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
  showHospitalMenuLink?: boolean;
}) {
  const flat = flattenGroups(groups);
  const activeHref = activeMainHref(pathname, flat);
  const ref = useRef<HTMLElement>(null);
  // the sections the person opened or closed by their arrow (the current one is open until they close it)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const pharmacyMode = isPharmacyPath(pathname) && !!pharmacyGroups && pharmacyGroups.length > 0;
  const radiologyMode = isRadiologyPath(pathname) && !!radiologyItems && radiologyItems.length > 0;

  useEffect(() => {
    if (pharmacyMode || radiologyMode) return;
    // jsdom has no scrollIntoView; a browser scrolls only when the item is out of sight
    ref.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView?.({
      block: 'nearest',
    });
  }, [pathname, pharmacyMode, radiologyMode]);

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
              const pages = item.children && item.children.length > 1 ? item.children : null;
              const Section = pages?.some((page) => page.href.includes('?'))
                ? NavSectionWithTab
                : NavSection;
              return (
                <Fragment key={`${groupIndex}-${item.href}`}>
                  {item.icon === 'administration' ? (
                    <p
                      className={cn(
                        'shell-nav-group-label',
                        'shell-nav-heading',
                        collapsed && 'visually-hidden',
                      )}
                    >
                      {staffCopy.shell.managementHeading}
                    </p>
                  ) : null}
                  <Section
                    item={item}
                    pages={pages}
                    pathname={pathname}
                    isCurrent={isCurrent}
                    collapsed={collapsed}
                    chosenOpen={openSections[item.href]}
                    onToggle={(open) => setOpenSections((all) => ({ ...all, [item.href]: open }))}
                    onNavigate={onNavigate}
                  />
                </Fragment>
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
  const contextRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname() ?? '';
  const resolvedGroups: ShellNavGroup[] = groups?.length
    ? groups
    : [{ label: '', items: items ?? [] }];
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
  // the same rule as the sidebar, so the breadcrumb never names another item than the highlighted one
  const currentHref = activeMainHref(pathname, flatItems);
  const currentItem = flatItems.find((item) => item.href === currentHref);
  const homeHref = flatItems[0]?.href;
  // the path starts with the section of the menu (never the hospital's name); the home page has none
  const crumbs: Crumb[] = [];
  if (currentItem && currentItem.href !== homeHref) {
    // (the hospital's log only: the HQ menu has no Management group)
    if (currentItem.href === '/app/activity') {
      crumbs.push({ label: staffCopy.shell.managementHeading });
    }
    crumbs.push({ label: currentItem.label });
  }
  // the dashboard too, for a person whose menu does not list it
  const onHome = pathname === '/app' || (!!homeHref && pathname === homeHref);

  const pageFor = (tab: string | null) =>
    currentPageLabel({
      pathname,
      tab,
      currentItem,
      pharmacyGroups,
      radiologyItems,
      profile: profileHref ? { href: profileHref, label: staffCopy.account.title } : undefined,
    });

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
    const showRail = allowCollapse && rail;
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
            <MenuLines aria-hidden="true" className="shell-menu-icon" />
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
              <span className="shell-brand-text">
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
                <span className={cn('shell-brand-subtitle', collapsedHere && 'visually-hidden')}>
                  {staffCopy.brandSubtitle}
                </span>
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
    const content = (
      <>
        <span className="shell-workspace-tile" aria-hidden="true">
          <Building2 className="shell-workspace-icon" />
        </span>
        {collapsedHere ? (
          <span className="visually-hidden">{title}</span>
        ) : (
          <span className="shell-workspace-text">
            <span className="shell-brand-hospital truncate">{title}</span>
            {workspaceHint ? <span className="shell-workspace-hint">{workspaceHint}</span> : null}
          </span>
        )}
      </>
    );
    // a person who may change branch: the card opens the same list as the top bar
    if (branchName && canSwitchBranch && activeBranchId) {
      return (
        <BranchSwitcher
          activeBranchName={branchName}
          hospitalName={hospitalText || String(title)}
          card={{ collapsed: collapsedHere, content }}
        />
      );
    }
    return (
      <Tooltip
        className="shell-brand-hospital-tip"
        content={tip}
        side={collapsedHere ? 'right' : 'bottom'}
      >
        <span className={cn('shell-workspace', collapsedHere && 'is-collapsed')} tabIndex={0}>
          {content}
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
              (rail || (collapseReady && collapsed)) && 'is-collapsed',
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
                <div ref={contextRef} className="shell-context" data-testid="shell-context">
                  {branchName && canSwitchBranch && activeBranchId ? (
                    <BranchSwitcher activeBranchName={branchName} hospitalName={hospitalText} />
                  ) : (
                    <div className="shell-context-text">
                      {hospitalText ? (
                        <span className="shell-context-hospital" title={hospitalText}>
                          {hospitalText}
                        </span>
                      ) : null}
                      {branchName ? (
                        <BranchChip name={branchName} />
                      ) : workspaceHint ? (
                        <span className="shell-context-hint">{workspaceHint}</span>
                      ) : null}
                    </div>
                  )}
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
                    onSwitchBranch={
                      branchName && canSwitchBranch && activeBranchId
                        ? () =>
                            // after this menu has closed, so the branch list takes the focus
                            requestAnimationFrame(() =>
                              contextRef.current?.querySelector('button')?.click(),
                            )
                        : undefined
                    }
                  />
                ) : null}
              </div>
            </header>
            <main id={staffCopy.mainLandmarkId} className="shell-main">
              {!onHome ? (
                <div className="shell-crumbs no-print">
                  <TopbarCrumbs crumbs={crumbs} pageFor={pageFor} />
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
