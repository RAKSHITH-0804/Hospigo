import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ApprovalsScreen } from '@/components/ipd/approvals-screen';
import { RefundRequestsList, type RefundFilter } from '@/components/opd/refund-requests-list';
import { ReturnsScreen } from '@/components/pharmacy/returns-screen';
import { AllBranchesToggle } from '@/components/shell/all-branches-toggle';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { billingAccess, billingTabHref } from '@/config/billing';
import { opdWebConfig } from '@/config/opd';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { IPD_API, type RefundList } from '@/lib/ipd/types';
import { API_OPD_REFUND_REQUESTS } from '@/lib/opd/server';
import type { RefundListResponse } from '@/lib/opd/tests-types';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { apiPath } from '@/lib/pharmacy/billing-api';
import type { Paged } from '@/lib/pharmacy/billing-types';
import type { ReturnRow } from '@/lib/pharmacy/returns-types';

const copy = staffCopy.billingArea.refunds;
const opdCopy = staffCopy.opd.tests.refunds;
const FILTER_IDS: readonly RefundFilter[] = ['REQUESTED', 'APPROVED', 'REJECTED', 'ALL'];
const PAGE_HREF = billingTabHref('refunds');

export const metadata: Metadata = { title: staffCopy.billingArea.tabs.refunds };

/**
 * Refunds and approvals: a section for each kind, each by its own right. OPD requests are decided here; inpatient
 * deposit refunds are also on the Inpatient approvals page; pharmacy returns are already done and only read.
 */
export default async function BillingRefundsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireKind('HOSPITAL');
  const permissions = session.permissions ?? [];
  const show = billingAccess(
    permissions,
    (session.enabledModules ?? []).map((m) => m.code),
  ).refunds;
  if (!show.opd && !show.ipd && !show.pharmacy) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const canDecide = permissions.includes('opd.refunds.approve');
  const query = (await searchParams) ?? {};
  const all = query.branch === 'ALL' && session.canSwitchBranch === true;

  // Approvers start on the open requests; everyone else on all of them.
  const rawFilter = typeof query.status === 'string' ? query.status : undefined;
  const filter: RefundFilter = FILTER_IDS.includes(rawFilter as RefundFilter)
    ? (rawFilter as RefundFilter)
    : canDecide
      ? 'REQUESTED'
      : 'ALL';
  const rawPage = Number(
    Array.isArray(query[opdWebConfig.refundsPageParam])
      ? undefined
      : query[opdWebConfig.refundsPageParam],
  );
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;

  const [opd, ipd, returns] = await Promise.all([
    show.opd
      ? fetchStaffOnServer<RefundListResponse>(API_OPD_REFUND_REQUESTS, {
          ...(filter === 'ALL' ? {} : { status: filter }),
          ...(all ? { branch: 'ALL' } : {}),
          page,
          pageSize: opdWebConfig.refundsPageSize,
        })
      : null,
    show.ipd ? fetchStaffOnServer<RefundList>(IPD_API.refundRequests) : null,
    show.pharmacy ? fetchStaffOnServer<Paged<ReturnRow>>(apiPath('returns')) : null,
  ]);

  return (
    <div className="section-stack">
      {opd ? (
        <section aria-label={copy.opdTitle} className="section-stack">
          {session.canSwitchBranch === true ? (
            <AllBranchesToggle href={`${PAGE_HREF}?status=${filter}`} active={all} />
          ) : null}
          {opd.status === 'ok' ? (
            <RefundRequestsList
              title={copy.opdTitle}
              data={opd.data}
              filter={filter}
              hrefFor={(f, p) =>
                `${PAGE_HREF}?status=${f}&${opdWebConfig.refundsPageParam}=${p}${all ? '&branch=ALL' : ''}`
              }
              canDecide={canDecide}
              currentUserId={session.id ?? null}
            />
          ) : (
            <div className="section-stack content-container-inner">
              <p className="type-label-strong">{opdCopy.loadErrorTitle}</p>
              <Alert tone="danger">{errorMessageFor(serverErrorCode(opd))}</Alert>
            </div>
          )}
        </section>
      ) : null}
      {ipd ? (
        <section aria-label={copy.ipdTitle}>
          <ApprovalsScreen
            title={copy.ipdTitle}
            description={copy.ipdDescription}
            initial={ipd.status === 'ok' ? ipd.data : null}
            initialErrorCode={ipd.status === 'ok' ? null : serverErrorCode(ipd)}
            canOpenFiles={permissions.includes('ipd.admissions.read')}
          />
        </section>
      ) : null}
      {returns ? (
        <section aria-label={copy.pharmacyTitle} className="section-stack content-container-inner">
          <PageHeader title={copy.pharmacyTitle} description={copy.pharmacyDescription} />
          <ReturnsScreen initial={returns.status === 'ok' ? returns.data : null} />
        </section>
      ) : null}
    </div>
  );
}
