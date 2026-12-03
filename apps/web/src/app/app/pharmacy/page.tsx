import { MedicinesScreen } from '@/components/pharmacy/medicines-screen';
import { PharmacyHome, type PharmacyTab } from '@/components/pharmacy/pharmacy-home';
import { requireKind } from '@/lib/auth/guards';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { API_PHARMACY_MEDICINES, type MedicinesResponse } from '@/lib/pharmacy/types';

/**
 * Pharmacy home (P1-1): one tab per list the person may use. The layout already checked the module
 * switch and a Pharmacy permission; each tab needs its own permission, and the API still decides every
 * call. The first page of a list is fetched here so the page paints with data.
 */
export default async function PharmacyPage() {
  const session = await requireKind('HOSPITAL');
  const may = (code: string) => session.permissions?.includes(code) ?? false;
  const tabs: PharmacyTab[] = [];

  if (may('pharmacy.masters.read')) {
    const medicines = await fetchStaffOnServer<MedicinesResponse>(API_PHARMACY_MEDICINES);
    tabs.push({
      value: 'medicines',
      content: (
        <MedicinesScreen
          initial={medicines.status === 'ok' ? medicines.data : null}
          initialErrorCode={medicines.status === 'ok' ? null : serverErrorCode(medicines)}
          canWrite={may('pharmacy.masters.write')}
          activeBranchId={session.activeBranchId ?? ''}
        />
      ),
    });
  }

  return <PharmacyHome tabs={tabs} />;
}
