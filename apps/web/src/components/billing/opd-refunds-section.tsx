import { RefundRequestsList } from '@/components/opd/refund-requests-list';
import { AllBranchesToggle } from '@/components/shell/all-branches-toggle';
import { Alert } from '@/components/ui/alert';
import { opdWebConfig } from '@/config/opd';
import { staffCopy } from '@/config/staff-copy';
import type { SessionResult } from '@/lib/auth/session';
import type { LoadedOpdRefunds } from '@/lib/opd/refunds-server';
import { errorMessageFor } from '@/lib/patients/client';
import { serverErrorCode } from '@/lib/patients/server';

const copy = staffCopy.billingArea.refunds;
const opdCopy = staffCopy.opd.tests.refunds;

/** The OPD refund requests with their filters, on the page at pageHref (Billing, or OPD without Billing). */
export function OpdRefundsSection({
  loaded: { result, filter, all, canDecide },
  session,
  pageHref,
}: {
  loaded: LoadedOpdRefunds;
  session: SessionResult;
  pageHref: string;
}) {
  return (
    <section aria-label={copy.opdTitle} className="section-stack">
      {session.canSwitchBranch === true ? (
        <AllBranchesToggle href={`${pageHref}?status=${filter}`} active={all} />
      ) : null}
      {result.status === 'ok' ? (
        <RefundRequestsList
          title={copy.opdTitle}
          data={result.data}
          filter={filter}
          hrefFor={(f, p) =>
            `${pageHref}?status=${f}&${opdWebConfig.refundsPageParam}=${p}${all ? '&branch=ALL' : ''}`
          }
          canDecide={canDecide}
          currentUserId={session.id ?? null}
        />
      ) : (
        <div className="section-stack content-container-inner">
          <p className="type-label-strong">{opdCopy.loadErrorTitle}</p>
          <Alert tone="danger">{errorMessageFor(serverErrorCode(result))}</Alert>
        </div>
      )}
    </section>
  );
}
