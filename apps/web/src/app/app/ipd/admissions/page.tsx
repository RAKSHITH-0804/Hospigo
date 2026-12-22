import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AdmissionsList } from '@/components/ipd/admissions-list';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { IPD_API, type AdmissionList, type IpdDoctor, type Rooms } from '@/lib/ipd/types';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.ipd.admissions.title };

export default async function AdmissionsPage() {
  const permissions = (await requireKind('HOSPITAL')).permissions ?? [];
  if (!permissions.includes('ipd.admissions.read')) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const [list, doctors, rooms] = await Promise.all([
    fetchStaffOnServer<AdmissionList>(IPD_API.admissions),
    fetchStaffOnServer<{ items: IpdDoctor[] }>(IPD_API.doctors),
    fetchStaffOnServer<Rooms>(IPD_API.rooms),
  ]);
  return (
    <AdmissionsList
      initial={list.status === 'ok' ? list.data : null}
      initialErrorCode={list.status === 'ok' ? null : serverErrorCode(list)}
      doctors={doctors.status === 'ok' ? doctors.data.items : []}
      categories={rooms.status === 'ok' ? rooms.data.categories : []}
    />
  );
}
