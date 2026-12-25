import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { TallyToSign } from '@/components/ipd/tally-to-sign';
import { isVisitingDoctorOnly } from '@/config/modules/ipd';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { IPD_API, type UnsignedTally, type VisitingPatients } from '@/lib/ipd/types';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.ipd.tally.toSignTitle };

/** A doctor's billing tally entries to sign. The API decides again on every call. */
export default async function IpdTallyPage() {
  const permissions = (await requireKind('HOSPITAL')).permissions ?? [];
  if (!permissions.includes('ipd.tally.sign')) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const visiting = isVisitingDoctorOnly(permissions);
  const [list, patients] = await Promise.all([
    fetchStaffOnServer<UnsignedTally>(IPD_API.unsignedTally),
    visiting ? fetchStaffOnServer<VisitingPatients>(IPD_API.visitingPatients) : null,
  ]);
  return (
    <TallyToSign
      initial={list.status === 'ok' ? list.data : null}
      initialErrorCode={list.status === 'ok' ? null : serverErrorCode(list)}
      canOpenFiles={permissions.includes('ipd.admissions.read')}
      patients={patients?.status === 'ok' ? patients.data.items : null}
    />
  );
}
