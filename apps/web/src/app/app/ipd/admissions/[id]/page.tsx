import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PatientFile } from '@/components/ipd/patient-file';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { IPD_API, type AccountView, type AdmissionFile } from '@/lib/ipd/types';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.ipd.file.title };

export default async function PatientFilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ tab?: string }>;
}) {
  const permissions = (await requireKind('HOSPITAL')).permissions ?? [];
  if (!permissions.includes('ipd.admissions.read')) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const { id } = await params;
  // a link from the dashboard or the report bell opens the Orders tab
  const tab = (await searchParams)?.tab === 'orders' ? 'orders' : 'overview';
  const path = `${IPD_API.admissions}/${encodeURIComponent(id)}`;
  const [result, account] = await Promise.all([
    fetchStaffOnServer<AdmissionFile>(path),
    permissions.includes('ipd.charges.read')
      ? fetchStaffOnServer<AccountView>(`${path}/account`)
      : null,
  ]);
  return (
    <PatientFile
      admissionId={id}
      initial={result.status === 'ok' ? result.data : null}
      initialErrorCode={result.status === 'ok' ? null : serverErrorCode(result)}
      canAllot={permissions.includes('ipd.beds.allot')}
      canEdit={permissions.includes('ipd.admissions.create')}
      canBilling={permissions.includes('ipd.insurance.manage')}
      canAdmin={permissions.includes('ipd.setup.write')}
      canDeposit={permissions.includes('ipd.deposits.collect')}
      canAskRefund={permissions.includes('ipd.refunds.request')}
      canOrder={permissions.includes('ipd.orders.raise')}
      canSheets={permissions.includes('ipd.sheets.read')}
      canViewProfile={permissions.includes('patients.registry.read')}
      initialTab={tab}
      tally={
        ['ipd.tally.write', 'ipd.tally.sign', 'ipd.charges.read'].some((code) =>
          permissions.includes(code),
        )
          ? {
              canWrite: permissions.includes('ipd.tally.write'),
              canSign: permissions.includes('ipd.tally.sign'),
            }
          : null
      }
      money={
        account
          ? {
              initial: account.status === 'ok' ? account.data : null,
              errorCode: account.status === 'ok' ? null : serverErrorCode(account),
              canWrite: permissions.includes('ipd.charges.write'),
              canApprove: permissions.includes('ipd.discounts.approve'),
            }
          : null
      }
    />
  );
}
