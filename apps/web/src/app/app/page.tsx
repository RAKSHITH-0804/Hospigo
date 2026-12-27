import { CircleAlert } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { DashboardInsights } from '@/components/dashboard/dashboard-insights';
import { AllBranchesToggle } from '@/components/shell/all-branches-toggle';
import { QuickLinks } from '@/components/dashboard/quick-links';
import { BILLING_MODULE } from '@/config/billing';
import { isVisitingDoctorOnly } from '@/config/modules/ipd';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';

export const metadata: Metadata = { title: staffCopy.pageTitles.dashboard };

export default async function StaffDashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ notice?: string; branch?: string }>;
}) {
  const session = await requireKind('HOSPITAL');
  // the dashboard is closed to a visiting doctor's login: their own page is the signing list
  if (isVisitingDoctorOnly(session.permissions)) redirect('/app/ipd/tally');
  const params = searchParams ? await searchParams : undefined;
  const unavailable = params?.notice === 'module-unavailable';
  const noPermission = params?.notice === 'no-permission';
  const all = params?.branch === 'ALL' && session.canSwitchBranch === true;

  return (
    <div className="dash-home">
      {unavailable ? (
        <p role="status" className="dash-notice tone-rose">
          <CircleAlert aria-hidden="true" />
          {sessionConfig.errorModuleUnavailable}
        </p>
      ) : null}
      {noPermission ? (
        <p role="status" className="dash-notice tone-rose">
          <CircleAlert aria-hidden="true" />
          {sessionConfig.errorNoPermission}
        </p>
      ) : null}
      <QuickLinks
        displayName={session.displayName}
        branchName={session.activeBranchName?.trim() || '—'}
        hospitalName={session.hospitalName?.trim() || staffCopy.brand}
        actions={
          session.canSwitchBranch === true ? (
            <AllBranchesToggle href="/app" active={all} note={false} />
          ) : undefined
        }
      />
      {all ? <p className="dash-branch-note">{staffCopy.allBranches.note}</p> : null}
      {/* the key draws it again when the toggle changes, so the numbers match the choice */}
      <DashboardInsights
        key={all ? 'all' : 'one'}
        allBranches={all}
        permissions={session.permissions ?? []}
        billingOn={(session.enabledModules ?? []).some((m) => m.code === BILLING_MODULE)}
        modules={(session.enabledModules ?? []).map((m) => m.code)}
      />
    </div>
  );
}
