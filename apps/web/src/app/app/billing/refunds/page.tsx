import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { OpdRefundsSection } from '@/components/billing/opd-refunds-section';
import { ApprovalsScreen } from '@/components/ipd/approvals-screen';
import { ReturnsScreen } from '@/components/pharmacy/returns-screen';
import { AllBranchesToggle } from '@/components/shell/all-branches-toggle';
import { PageHeader } from '@/components/ui/page-header';
import {
  billingAccess,
  billingNotice,
  billingTabHref,
  OPD_REFUNDS_OUTSIDE_BILLING_HREF,
  opdRefundsOutsideBilling,
} from '@/config/billing';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { IPD_API, type RefundList } from '@/lib/ipd/types';
import { fetchOpdRefunds, queryString, type RefundSearchParams } from '@/lib/opd/refunds-server';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { apiPath } from '@/lib/pharmacy/billing-api';
import type { Paged } from '@/lib/pharmacy/billing-types';
import type { ReturnRow } from '@/lib/pharmacy/returns-types';

const copy = staffCopy.billingArea.refunds;
const PAGE_HREF = billingTabHref('refunds');

export const metadata: Metadata = { title: staffCopy.billingArea.tabs.refunds };

/**
 * Refunds and approvals: a section for each kind, each by its own right. OPD requests are decided here; inpatient
 * deposit refunds are also on the Inpatient approvals page; pharmacy returns are already done and only read.
 * On a branch without Billing the OPD requests have their own address under OPD.
 */
export default async function BillingRefundsPage({
  searchParams,
}: {
  searchParams?: Promise<RefundSearchParams>;
}) {
  const session = await requireKind('HOSPITAL');
  const permissions = session.permissions ?? [];
  const modules = (session.enabledModules ?? []).map((m) => m.code);
  const query = (await searchParams) ?? {};
  if (opdRefundsOutsideBilling(permissions, modules)) {
    redirect(`${OPD_REFUNDS_OUTSIDE_BILLING_HREF}${queryString(query)}`);
  }
  const show = billingAccess(permissions, modules).refunds;
  if (!show.opd && !show.ipd && !show.pharmacy) {
    redirect(`${sessionConfig.homeHospital}?notice=${billingNotice(modules)}`);
  }

  const [opd, ipd, returns] = await Promise.all([
    show.opd ? fetchOpdRefunds(session, query) : null,
    show.ipd ? fetchStaffOnServer<RefundList>(IPD_API.refundRequests) : null,
    show.pharmacy ? fetchStaffOnServer<Paged<ReturnRow>>(apiPath('returns')) : null,
  ]);

  return (
    <div className="section-stack content-container-inner billing-refunds">
      <PageHeader
        title={copy.title}
        actions={
          opd && session.canSwitchBranch === true ? (
            <AllBranchesToggle href={`${PAGE_HREF}?status=${opd.filter}`} active={opd.all} inline />
          ) : undefined
        }
      />
      {opd ? (
        <OpdRefundsSection embedded loaded={opd} session={session} pageHref={PAGE_HREF} />
      ) : null}
      {ipd ? (
        <ApprovalsScreen
          embedded
          title={copy.ipdTitle}
          description={copy.ipdDescription}
          initial={ipd.status === 'ok' ? ipd.data : null}
          initialErrorCode={ipd.status === 'ok' ? null : serverErrorCode(ipd)}
          canOpenFiles={permissions.includes('ipd.admissions.read')}
        />
      ) : null}
      {returns ? (
        <div className="ui-panel ui-panel-table" title={copy.pharmacyDescription}>
          <ReturnsScreen
            title={copy.pharmacyTitle}
            initial={returns.status === 'ok' ? returns.data : null}
          />
        </div>
      ) : null}
    </div>
  );
}
