import type { ReactNode } from 'react';
import { notificationIdsFor } from '@/config/notifications';
import { NotificationsProvider } from '@/components/notifications/notifications-provider';
import { GlobalSearch } from '@/components/search/global-search';
import { AppShell } from '@/components/shell/app-shell';
import {
  BILLING_HREF,
  billingAccess,
  billingTabHref,
  billingTabs,
  OPD_REFUNDS_OUTSIDE_BILLING_HREF,
  opdRefundsOutsideBilling,
  showsBillingMenu,
} from '@/config/billing';
import {
  hasInvestigations,
  INVESTIGATIONS_HREF,
  investigationsAccess,
} from '@/config/investigations';
import { shellNavFromEnabledModules, type ShellNavItem } from '@/config/modules';
import { ipdSections, isVisitingDoctorOnly } from '@/config/modules/ipd';
import { isPharmacyOnly } from '@/config/modules/pharmacy';
import { pharmacyNavFor } from '@/config/pharmacy-nav';
import { radiologyMenuIsFlat, radiologyNavFor } from '@/config/radiology-nav';
import { RADIOLOGY_HOME_HREF } from '@/config/modules/radiology';
import { isRadiologyOnly, RADIOLOGY_PERMISSION } from '@/config/radiology-permissions';
import { buildSearchPages, searchSettingsGroups, searchSourcesFor } from '@/config/search';
import {
  ADMINISTRATION_BASE_ROUTE,
  firstSectionRoute,
  groupSettingsSections,
  SETTINGS_BASE_ROUTE,
  visibleSettingsSections,
} from '@/config/settings-sections';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { hospitalTerms, termOr } from '@/lib/terminology/server';
import { enterTerms } from '@/lib/terminology/terms-server';
import { TermsProvider } from '@/components/shell/terms-provider';

export default async function StaffLayout({ children }: { children: ReactNode }) {
  const session = await requireKind('HOSPITAL');
  // the hospital's own words for a few menu entries (Indigo sets them; standard words otherwise)
  const terms = await hospitalTerms(session.id);
  enterTerms(terms);
  const moduleItems = shellNavFromEnabledModules(
    session.enabledModules ?? [],
    session.permissions ?? [],
  ).map((item) =>
    item.href === '/app/opd' ? { ...item, label: termOr(terms, 'queue', item.label) } : item,
  );
  // The Radiology menu of this person (the pages they may open). Super Admin and Admin keep two levels (the hospital menu,
  // then this menu inside Radiology); every other role gets ONE sidebar with these items directly.
  const radiologyItems = radiologyNavFor(session.permissions).map((i) => ({
    key: i.key,
    href: i.href,
    label: staffCopy.radiology.nav.items[i.key] ?? i.key,
    alsoPaths: i.alsoPaths,
  }));
  const radiologyOnMenu = moduleItems.some((item) => item.href === RADIOLOGY_HOME_HREF);
  const radiologyFlat =
    radiologyOnMenu && radiologyItems.length > 0 && radiologyMenuIsFlat(session.permissions);
  const radiologyFlatItems: ShellNavItem[] = radiologyFlat
    ? radiologyItems.map((i) => ({
        href: i.href,
        label: i.label,
        icon: i.key === 'dashboard' ? 'radiology' : `radiology-${i.key}`,
      }))
    : [];
  // a person who works in Radiology only has no use for the hospital dashboard
  // a visiting doctor's login has one page only: no dashboard entry
  const dropHospitalDashboard =
    (radiologyFlat && isRadiologyOnly(session.permissions)) ||
    isVisitingDoctorOnly(session.permissions);
  // Dashboard first, then Patients, then clinical modules, then Settings last.
  const dashboard = dropHospitalDashboard
    ? undefined
    : moduleItems.find((item) => item.href === '/app');
  const modules = moduleItems.filter(
    (item) => item.href !== '/app' && !(radiologyFlat && item.href === RADIOLOGY_HOME_HREF),
  );
  const navItems: ShellNavItem[] = [];
  if (dashboard) {
    navItems.push(dashboard);
  }
  if (session.permissions?.includes('patients.registry.read')) {
    navItems.push({
      href: '/app/patients',
      label: termOr(terms, 'patients', staffCopy.nav.patients),
      icon: 'patients',
    });
  }
  // OPD queue sits right after Patients for every role; then Investigations (lab tests and scans at reception) for
  // the people who bill or look up receipts; the other modules keep their order
  // the OPD item leads to the queue: without the queue right there is nothing behind it (refunds and the collection
  // report are in Billing)
  if (session.permissions?.includes('opd.queue.read')) {
    navItems.push(...modules.filter((item) => item.href === '/app/opd'));
  }
  if (
    hasInvestigations(
      investigationsAccess(
        session.permissions,
        (session.enabledModules ?? []).map((m) => m.code),
      ),
    )
  ) {
    navItems.push({
      href: INVESTIGATIONS_HREF,
      label: staffCopy.investigations.nav.title,
      icon: 'investigations',
    });
  }
  if (
    showsBillingMenu(
      session.permissions,
      (session.enabledModules ?? []).map((m) => m.code),
    )
  ) {
    navItems.push({
      href: BILLING_HREF,
      label: staffCopy.billingArea.nav.title,
      icon: 'billing',
      // the same list as the Billing tabs
      children: billingTabs(
        billingAccess(
          session.permissions,
          (session.enabledModules ?? []).map((m) => m.code),
        ),
      ).map((tab) => ({ href: billingTabHref(tab), label: staffCopy.billingArea.tabs[tab]! })),
    });
  }
  // without the Billing module the OPD refund requests keep a menu entry of their own
  if (
    opdRefundsOutsideBilling(
      session.permissions,
      (session.enabledModules ?? []).map((m) => m.code),
    )
  ) {
    navItems.push({
      href: OPD_REFUNDS_OUTSIDE_BILLING_HREF,
      label: staffCopy.billingArea.nav.refunds,
      icon: 'refunds',
    });
  }
  navItems.push(...radiologyFlatItems);
  navItems.push(
    ...modules
      .filter((item) => item.href !== '/app/opd')
      .map((item) =>
        item.href === '/app/ipd' ? { ...item, children: ipdSections(session.permissions) } : item,
      ),
  );
  if (
    ['user.read', 'role.read', 'opd.doctors.read'].some((p) => session.permissions?.includes(p))
  ) {
    navItems.push({
      // Administration has no landing page: the entry opens the first page this person may use
      href:
        firstSectionRoute(session.permissions, {
          area: 'administration',
          canSwitchBranch: (session.hospitalWide ?? session.canSwitchBranch) === true,
        }) ?? ADMINISTRATION_BASE_ROUTE,
      match: ADMINISTRATION_BASE_ROUTE,
      label: staffCopy.nav.administration,
      icon: 'administration',
      children: visibleSettingsSections(session.permissions, {
        area: 'administration',
        canSwitchBranch: (session.hospitalWide ?? session.canSwitchBranch) === true,
      }).map((section) => ({
        href: section.route,
        label: staffCopy.settings.sections[section.copyKey],
      })),
    });
  }
  // The activity log: the Super Admin and the Admin (the permission the system roles hold)
  if (session.permissions?.includes('audit.read')) {
    navItems.push({
      href: '/app/activity',
      label: staffCopy.activity.navLabel,
      icon: 'activity',
    });
  }
  // Settings: the hospital settings, or only the Pharmacy set-up for a Pharmacy Admin (no hospital settings right)
  if (
    session.permissions?.includes('hospital.settings.read') ||
    ((session.enabledModules ?? []).some((m) => m.code === 'IPD') &&
      session.permissions?.includes('ipd.setup.write')) ||
    ((session.enabledModules ?? []).some((m) => m.code === 'PHARMACY') &&
      session.permissions?.includes('pharmacy.settings.write')) ||
    // a Radiology admin without hospital settings still reaches the Radiology set-up
    ((session.enabledModules ?? []).some((m) => m.code === 'RADIOLOGY') &&
      [
        RADIOLOGY_PERMISSION.catalogueRead,
        // the technician reads the stock to record what a scan used, but does not manage it: no Settings for that
        RADIOLOGY_PERMISSION.stockAdjust,
        RADIOLOGY_PERMISSION.import,
      ].some((p) => session.permissions?.includes(p)))
  ) {
    navItems.push({
      // Settings has no landing page either: the entry opens the first section this person may use
      href:
        firstSectionRoute(session.permissions, {
          area: 'settings',
          canSwitchBranch: (session.hospitalWide ?? session.canSwitchBranch) === true,
          enabledModules: (session.enabledModules ?? []).map((m) => m.code),
        }) ?? SETTINGS_BASE_ROUTE,
      match: SETTINGS_BASE_ROUTE,
      label: staffCopy.nav.settings,
      icon: 'settings',
    });
  }

  // the Pharmacy menu of the sidebar's Pharmacy mode (the items this person may open, under their small labels)
  const pharmacyGroups = pharmacyNavFor(session.permissions).map((g) => ({
    label: g.group === 'main' ? '' : (staffCopy.pharmacy.nav.groups[g.group] ?? ''),
    items: g.items.map((i) => ({
      key: i.key,
      href: i.href,
      label: staffCopy.pharmacy.nav.items[i.key] ?? i.key,
      tab: i.tab,
      alsoPaths: i.alsoPaths,
      badge: i.badge,
    })),
  }));
  const settingsGroups = groupSettingsSections(
    visibleSettingsSections(session.permissions, {
      canSwitchBranch: (session.hospitalWide ?? session.canSwitchBranch) === true,
      enabledModules: (session.enabledModules ?? []).map((m) => m.code),
    }),
  ).map((g) => ({
    label: staffCopy.settings.groups[g.group],
    items: g.sections.map((section) => ({
      href: section.route,
      label: staffCopy.settings.sections[section.copyKey],
    })),
  }));
  const pharmacyOnly = isPharmacyOnly(session.permissions);
  // "← Hospital menu" only makes sense when the main menu holds more than Dashboard and Pharmacy (a Pharmacy Admin has Settings)
  const hospitalMenuHasMore = navItems.some((i) => i.href !== '/app' && i.href !== '/app/pharmacy');

  // the kinds the bell asks about (config/notifications.ts): refund requests, leave requests, new scan reports
  const notificationIds = notificationIdsFor(
    session.permissions,
    (session.enabledModules ?? []).map((m) => m.code),
  );
  // the search box finds only what the menus above offer, and asks only for the records this person may read
  const enabledCodes = (session.enabledModules ?? []).map((m) => m.code);
  const searchPages = buildSearchPages({
    items: navItems,
    pharmacyGroups,
    radiologyItems: radiologyFlat ? [] : radiologyItems,
    settingsGroups: searchSettingsGroups(session.permissions, {
      canSwitchBranch: (session.hospitalWide ?? session.canSwitchBranch) === true,
      enabledModules: enabledCodes,
    }),
    investigations: investigationsAccess(session.permissions, enabledCodes),
    profileHref: '/app/profile',
  });
  const hospitalTitle = session.hospitalName?.trim() || staffCopy.brand;
  const branchName = session.activeBranchName?.trim() || '—';

  return (
    <TermsProvider terms={terms}>
      <NotificationsProvider enabledIds={notificationIds}>
        <div className="viewport-fill">
          <AppShell
            pharmacyGroups={pharmacyGroups}
            radiologyItems={radiologyFlat ? [] : radiologyItems}
            settingsGroups={settingsGroups}
            pharmacyOnly={pharmacyOnly && !hospitalMenuHasMore}
            brandLabel={staffCopy.brand}
            title={hospitalTitle}
            workspaceHint={branchName}
            groups={[{ label: '', items: navItems }]}
            branchName={branchName}
            activeBranchId={session.activeBranchId}
            canSwitchBranch={session.canSwitchBranch === true}
            userDisplayName={session.displayName}
            userEmail={session.email}
            roleCodes={session.roleCodes ?? []}
            hospitalName={hospitalTitle}
            profileHref="/app/profile"
            userId={session.id}
            photoVersion={session.photoVersion ?? null}
            photoKind="HOSPITAL"
            search={
              <GlobalSearch
                pages={searchPages}
                sources={searchSourcesFor(session.permissions, enabledCodes)}
                scopeKey={session.activeBranchId}
              />
            }
          >
            {children}
          </AppShell>
        </div>
      </NotificationsProvider>
    </TermsProvider>
  );
}
