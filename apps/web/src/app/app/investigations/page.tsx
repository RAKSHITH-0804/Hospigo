import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { InvestigationsTabs } from '@/components/investigations/investigations-tabs';
import { ReceiptsList } from '@/components/investigations/receipts-list';
import { ScanStatusList } from '@/components/investigations/scan-status-list';
import { TestsToBill } from '@/components/opd/tests-to-bill';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { hasInvestigations, investigationsAccess } from '@/config/investigations';
import { RADIOLOGY_PERMISSION as R } from '@/config/radiology-permissions';
import { opdWebConfig } from '@/config/opd';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { API_OPD_PAYMENT_MODES } from '@/lib/opd/server';
import type { PendingTestsResponse } from '@/lib/opd/tests-types';
import type { PaymentModesResponse } from '@/lib/opd/types';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import {
  API_INVESTIGATIONS_PENDING,
  API_INVESTIGATIONS_RECEIPTS,
  API_RADIOLOGY_PAYMENT_MODES,
  API_RADIOLOGY_PENDING,
  API_RADIOLOGY_STATUS,
  type ReceiptsResponse,
  type ScanStatusResponse,
} from '@/lib/radiology/types';

const copy = staffCopy.opd.tests.reception;

export const metadata: Metadata = { title: staffCopy.investigations.pageTitles.home };

/**
 * Investigations: the reception's page for lab tests and scans. "Tests to bill" lists both kinds together (ONE bill and
 * ONE receipt for what the patient takes); "Receipts" finds a bill by number, UHID or name and prints it again. A
 * scan-only billing desk (a big hospital) bills scans only. Only the open tab is fetched; the API checks every call.
 */
export default async function InvestigationsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireKind('HOSPITAL');
  const access = investigationsAccess(
    session.permissions,
    (session.enabledModules ?? []).map((m) => m.code),
  );
  if (!hasInvestigations(access)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const params = (await searchParams) ?? {};
  const tab =
    params.tab === 'status' && access.status
      ? 'status'
      : params.tab === 'receipts' && access.receipts
        ? 'receipts'
        : access.bill
          ? 'bill'
          : access.receipts
            ? 'receipts'
            : 'status';
  const tabs = <InvestigationsTabs access={access} active={tab} />;

  if (tab === 'status') {
    const result = await fetchStaffOnServer<ScanStatusResponse>(
      `${API_RADIOLOGY_STATUS}?sort=date_desc`,
    );
    return (
      <ScanStatusList
        tabs={tabs}
        initial={result.status === 'ok' ? result.data : null}
        initialErrorCode={result.status === 'ok' ? null : serverErrorCode(result)}
        canOpenReport={session.permissions?.includes(R.reportRead) === true}
        canRaiseReportReview={session.permissions?.includes('opd.reportreview.create') === true}
      />
    );
  }

  if (tab === 'receipts') {
    const result = await fetchStaffOnServer<ReceiptsResponse>(API_INVESTIGATIONS_RECEIPTS);
    return (
      <ReceiptsList
        tabs={tabs}
        initial={result.status === 'ok' ? result.data : null}
        initialErrorCode={result.status === 'ok' ? null : serverErrorCode(result)}
        canRefund={session.permissions?.includes('opd.refunds.request') === true}
      />
    );
  }

  const combined = access.bill === 'combined';
  // Independent first-paint fetches run in parallel.
  const [pending, modes] = await Promise.all([
    fetchStaffOnServer<PendingTestsResponse>(
      combined ? API_INVESTIGATIONS_PENDING : API_RADIOLOGY_PENDING,
    ),
    fetchStaffOnServer<PaymentModesResponse>(
      combined ? API_OPD_PAYMENT_MODES : API_RADIOLOGY_PAYMENT_MODES,
    ),
  ]);
  if (pending.status !== 'ok') {
    return (
      <div className="section-stack content-container-inner">
        <PageHeader title={copy.title} description={copy.description} />
        {tabs}
        <div className="flex flex-col gap-[var(--space-2)]">
          <p className="type-label-strong">{copy.loadErrorTitle}</p>
          <Alert tone="danger">{errorMessageFor(serverErrorCode(pending))}</Alert>
        </div>
      </div>
    );
  }
  if (modes.status !== 'ok') {
    return (
      <div className="section-stack content-container-inner">
        <PageHeader title={copy.title} description={copy.description} />
        {tabs}
        <div className="flex flex-col gap-[var(--space-2)]">
          <p className="type-label-strong">{staffCopy.opd.newVisit.paymentModesErrorTitle}</p>
          <Alert tone="danger">{errorMessageFor(serverErrorCode(modes))}</Alert>
        </div>
      </div>
    );
  }
  if (modes.data.items.length === 0 || !modes.data.defaultCode) {
    return (
      <div className="section-stack content-container-inner">
        <PageHeader title={copy.title} description={copy.description} />
        {tabs}
        <EmptyState title={staffCopy.opd.newVisit.noPaymentModes} />
      </div>
    );
  }
  return (
    <TestsToBill
      tabs={tabs}
      initial={pending.data}
      paymentModes={{
        items: modes.data.items,
        defaultCode: modes.data.defaultCode,
        maxLines: modes.data.maxLines,
      }}
      refreshSeconds={opdWebConfig.pendingRefreshSeconds}
      mode={combined ? 'combined' : 'scans'}
      wording={combined ? undefined : staffCopy.radiology.billPanel}
      scansLocked={session.permissions?.includes(R.billsCollect) !== true}
      canCreateScanOrder={
        session.permissions?.includes(R.ordersCreate) === true &&
        (session.enabledModules ?? []).some((m) => m.code === 'RADIOLOGY')
      }
    />
  );
}
