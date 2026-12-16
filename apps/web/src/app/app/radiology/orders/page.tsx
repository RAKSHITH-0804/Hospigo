import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/states/empty-state';
import { ScansToBill } from '@/components/radiology/scans-to-bill';
import { opdWebConfig } from '@/config/opd';
import { RADIOLOGY_PERMISSION } from '@/config/radiology-permissions';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import type { PaymentModesResponse } from '@/lib/opd/types';
import {
  API_RADIOLOGY_PAYMENT_MODES,
  API_RADIOLOGY_PENDING,
  type PendingScansResponse,
} from '@/lib/radiology/types';

const copy = staffCopy.radiology.orders;

export const metadata: Metadata = { title: staffCopy.radiology.pageTitles.orders };

/** Radiology, Scans to bill: the scans doctors ordered that nobody has billed yet (the API checks the permission). */
export default async function ScansToBillPage() {
  const session = await requirePermission(RADIOLOGY_PERMISSION.ordersRead);
  // The counter bills with radiology.bills.collect alone; the payment modes (its own route) are needed only for that.
  const canBill = session.permissions?.includes(RADIOLOGY_PERMISSION.billsCollect) ?? false;
  // Independent first-paint fetches run in parallel.
  const [pending, modes] = await Promise.all([
    fetchStaffOnServer<PendingScansResponse>(API_RADIOLOGY_PENDING),
    canBill ? fetchStaffOnServer<PaymentModesResponse>(API_RADIOLOGY_PAYMENT_MODES) : null,
  ]);
  if (pending.status !== 'ok') {
    return (
      <div className="flex flex-col gap-[var(--space-2)]">
        <p className="type-label-strong">{copy.loadErrorTitle}</p>
        <Alert tone="danger">{errorMessageFor(serverErrorCode(pending))}</Alert>
      </div>
    );
  }
  if (modes && modes.status !== 'ok') {
    return (
      <div className="flex flex-col gap-[var(--space-2)]">
        <p className="type-label-strong">{staffCopy.radiology.billPanel.paymentModesError}</p>
        <Alert tone="danger">{errorMessageFor(serverErrorCode(modes))}</Alert>
      </div>
    );
  }
  if (modes && (modes.data.items.length === 0 || !modes.data.defaultCode)) {
    return <EmptyState title={staffCopy.radiology.billPanel.noPaymentModes} />;
  }
  return (
    <ScansToBill
      initial={pending.data}
      refreshSeconds={opdWebConfig.pendingRefreshSeconds}
      paymentModes={
        modes
          ? {
              items: modes.data.items,
              defaultCode: modes.data.defaultCode!,
              maxLines: modes.data.maxLines,
            }
          : null
      }
    />
  );
}
