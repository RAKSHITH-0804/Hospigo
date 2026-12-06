import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ImportsScreen } from '@/components/settings/imports-screen';
import { importScreenConfig } from '@/config/imports';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { API_IMPORTS, type ImportListResponse } from '@/lib/imports/types';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';

/**
 * Pharmacy, upload a medicine list (P1-1): the shared Excel upload, offering the medicines list only. It
 * needs pharmacy.masters.write here; the API checks the same permission on every call.
 */
export default async function PharmacyUploadPage() {
  const session = await requireKind('HOSPITAL');
  if (!session.permissions?.includes(PHARMACY_PERMISSION.mastersWrite)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const batches = await fetchStaffOnServer<ImportListResponse>(API_IMPORTS, {
    page: 1,
    pageSize: importScreenConfig.historyPageSize,
  });
  return (
    <div className="section-stack content-container-inner">
      <Link
        href={pharmacyTabHref('medicines')}
        className="type-label text-primary underline-offset-4 hover:underline"
      >
        {staffCopy.pharmacy.upload.back}
      </Link>
      <ImportsScreen
        initial={batches.status === 'ok' ? batches.data : null}
        initialErrorCode={batches.status === 'ok' ? null : serverErrorCode(batches)}
        allowPrices={false}
        onlyTypes={['MEDICINES', 'SUPPLIERS']}
      />
    </div>
  );
}
