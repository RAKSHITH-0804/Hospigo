import type { Metadata } from 'next';
import { RadiologyBills } from '@/components/radiology/radiology-bills';
import { RADIOLOGY_PERMISSION } from '@/config/radiology-permissions';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { API_RADIOLOGY_BILLS, type RadiologyBillsResponse } from '@/lib/radiology/types';

export const metadata: Metadata = { title: staffCopy.radiology.pageTitles.bills };

/** Radiology, Scan bills: the bills of scans at this branch (the API checks the permission). */
export default async function RadiologyBillsPage() {
  await requirePermission(RADIOLOGY_PERMISSION.billsRead);
  const result = await fetchStaffOnServer<RadiologyBillsResponse>(API_RADIOLOGY_BILLS);
  return (
    <RadiologyBills
      initial={result.status === 'ok' ? result.data : null}
      initialErrorCode={result.status === 'ok' ? null : serverErrorCode(result)}
    />
  );
}
