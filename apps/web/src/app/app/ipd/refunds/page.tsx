import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ApprovalsScreen } from '@/components/ipd/approvals-screen';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { IPD_API, type CancelList, type RefundList } from '@/lib/ipd/types';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.ipd.approvals.title };

/** What waits for an Admin: the screen opens for either right. The API decides again on every call. */
export default async function IpdApprovalsPage() {
  const permissions = (await requireKind('HOSPITAL')).permissions ?? [];
  const refunds = permissions.includes('ipd.refunds.approve');
  // admissions are decided with the first right, orders with the second
  const cancels =
    permissions.includes('ipd.setup.write') || permissions.includes('ipd.discounts.approve');
  if (!refunds && !cancels) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const [list, asked] = await Promise.all([
    refunds ? fetchStaffOnServer<RefundList>(IPD_API.refundRequests) : null,
    cancels ? fetchStaffOnServer<CancelList>(IPD_API.cancellationRequests) : null,
  ]);
  return (
    <ApprovalsScreen
      refunds={refunds}
      initial={list?.status === 'ok' ? list.data : null}
      initialErrorCode={!list || list.status === 'ok' ? null : serverErrorCode(list)}
      cancellations={
        asked && {
          initial: asked.status === 'ok' ? asked.data : null,
          errorCode: asked.status === 'ok' ? null : serverErrorCode(asked),
        }
      }
      canOpenFiles={permissions.includes('ipd.admissions.read')}
    />
  );
}
