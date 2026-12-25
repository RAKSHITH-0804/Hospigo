import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { fill } from '@/lib/opd/clinical-format';
import { fetchStaffOnServer } from '@/lib/patients/server';
import { API_RADIOLOGY_NOTICES, type ReportNotices } from '@/lib/radiology/types';

export const metadata: Metadata = { title: staffCopy.ipd.reports.title };

/** The patient files with a scan report the doctor has not opened yet: where the bell leads for inpatients. */
export default async function IpdReportsPage() {
  const permissions = (await requireKind('HOSPITAL')).permissions ?? [];
  if (!permissions.includes('ipd.admissions.read')) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const copy = staffCopy.ipd.reports;
  const notices = await fetchStaffOnServer<ReportNotices>(API_RADIOLOGY_NOTICES);
  const files = notices.status === 'ok' ? (notices.data.admissions ?? []) : [];
  return (
    <div className="section-stack">
      <PageHeader title={copy.title} />
      {notices.status !== 'ok' ? <Alert tone="danger">{copy.loadError}</Alert> : null}
      {notices.status === 'ok' && files.length === 0 ? (
        <p className="type-label text-muted-foreground">{copy.none}</p>
      ) : null}
      <ul className="stack-tight">
        {files.map((f) => (
          <li key={f.admissionId}>
            <Link href={`/app/ipd/admissions/${f.admissionId}?tab=orders`} className="underline">
              {fill(copy.line, { ip: f.ipNumber, n: String(f.reports) })}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
