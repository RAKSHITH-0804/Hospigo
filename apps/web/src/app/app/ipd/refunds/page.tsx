import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ApprovalsScreen } from '@/components/ipd/approvals-screen';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { IPD_API, type RefundList } from '@/lib/ipd/types';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.ipd.approvals.title };

/** Deposit refunds to approve. The API decides again on every call. */
export default async function IpdApprovalsPage() {
  const permissions = (await requireKind('HOSPITAL')).permissions ?? [];
  if (!permissions.includes('ipd.refunds.approve')) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const list = await fetchStaffOnServer<RefundList>(IPD_API.refundRequests);
  return (
    <ApprovalsScreen
      initial={list.status === 'ok' ? list.data : null}
      initialErrorCode={list.status === 'ok' ? null : serverErrorCode(list)}
      canOpenFiles={permissions.includes('ipd.admissions.read')}
    />
  );
}
