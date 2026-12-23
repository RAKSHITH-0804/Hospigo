import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PatientFile } from '@/components/ipd/patient-file';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { IPD_API, type AdmissionFile } from '@/lib/ipd/types';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.ipd.file.title };

export default async function PatientFilePage({ params }: { params: Promise<{ id: string }> }) {
  const permissions = (await requireKind('HOSPITAL')).permissions ?? [];
  if (!permissions.includes('ipd.admissions.read')) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const { id } = await params;
  const result = await fetchStaffOnServer<AdmissionFile>(
    `${IPD_API.admissions}/${encodeURIComponent(id)}`,
  );
  return (
    <PatientFile
      admissionId={id}
      initial={result.status === 'ok' ? result.data : null}
      initialErrorCode={result.status === 'ok' ? null : serverErrorCode(result)}
      canAllot={permissions.includes('ipd.beds.allot')}
      canEdit={permissions.includes('ipd.admissions.create')}
      canAdmin={permissions.includes('ipd.setup.write')}
    />
  );
}
