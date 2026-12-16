import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { ScansToBill } from '@/components/radiology/scans-to-bill';
import { opdWebConfig } from '@/config/opd';
import { RADIOLOGY_PERMISSION } from '@/config/radiology-permissions';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { errorMessageFor } from '@/lib/patients/client';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { API_RADIOLOGY_PENDING, type PendingScansResponse } from '@/lib/radiology/types';

const copy = staffCopy.radiology.orders;

export const metadata: Metadata = { title: staffCopy.radiology.pageTitles.orders };

/** Radiology, Scans to bill: the scans doctors ordered that nobody has billed yet (the API checks the permission). */
export default async function ScansToBillPage() {
  await requirePermission(RADIOLOGY_PERMISSION.ordersRead);
  const pending = await fetchStaffOnServer<PendingScansResponse>(API_RADIOLOGY_PENDING);
  if (pending.status !== 'ok') {
    return (
      <div className="flex flex-col gap-[var(--space-2)]">
        <p className="type-label-strong">{copy.loadErrorTitle}</p>
        <Alert tone="danger">{errorMessageFor(serverErrorCode(pending))}</Alert>
      </div>
    );
  }
  return <ScansToBill initial={pending.data} refreshSeconds={opdWebConfig.pendingRefreshSeconds} />;
}
