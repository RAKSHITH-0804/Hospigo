import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { TallyToSign } from '@/components/ipd/tally-to-sign';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { IPD_API, type UnsignedTally } from '@/lib/ipd/types';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.ipd.tally.toSignTitle };

/** A doctor's billing tally entries to sign. The API decides again on every call. */
export default async function IpdTallyPage() {
  const permissions = (await requireKind('HOSPITAL')).permissions ?? [];
  if (!permissions.includes('ipd.tally.sign')) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const list = await fetchStaffOnServer<UnsignedTally>(IPD_API.unsignedTally);
  return (
    <TallyToSign
      initial={list.status === 'ok' ? list.data : null}
      initialErrorCode={list.status === 'ok' ? null : serverErrorCode(list)}
      canOpenFiles={permissions.includes('ipd.admissions.read')}
    />
  );
}
