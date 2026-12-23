import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { NewAdmissionScreen } from '@/components/ipd/new-admission';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { IPD_API, type IpdDoctor } from '@/lib/ipd/types';
import { fetchStaffOnServer } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.ipd.admit.title };

export default async function NewAdmissionPage() {
  const permissions = (await requireKind('HOSPITAL')).permissions ?? [];
  if (!permissions.includes('ipd.admissions.create')) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const doctors = await fetchStaffOnServer<{ items: IpdDoctor[] }>(IPD_API.doctors);
  return (
    <NewAdmissionScreen
      doctors={doctors.status === 'ok' ? doctors.data.items : []}
      canAllot={permissions.includes('ipd.beds.allot')}
      canRegister={permissions.includes('patients.registry.write')}
      canCollect={permissions.includes('ipd.deposits.collect')}
      canReadAdmissions={permissions.includes('ipd.admissions.read')}
      canReadBoard={permissions.includes('ipd.board.read')}
    />
  );
}
