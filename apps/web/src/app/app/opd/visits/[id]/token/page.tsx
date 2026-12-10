import type { Metadata } from 'next';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { tokenSlipPageCss } from '@/config/print';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { apiVisitPath } from '@/lib/opd/server';
import type { VisitView } from '@/lib/opd/types';
import { errorMessageFor } from '@/lib/patients/client';
import { formatDateOnly } from '@/lib/patients/format';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';

const copy = staffCopy.print.visitToken;

export const metadata: Metadata = { title: copy.pageTitle };

/**
 * The visit token: a small slip (80 x 50 mm) with the token number, the patient and the doctor. It is printed
 * directly from the Patients list and from the screen after payment; the hospital and branch names come from data.
 */
export default async function VisitTokenPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission('opd.visits.read');
  const { id } = await params;
  const visit = await fetchStaffOnServer<VisitView>(apiVisitPath(id));
  if (visit.status === 'notFound') {
    return <EmptyState title={copy.notFoundTitle} description={copy.notFoundDescription} />;
  }
  if (visit.status !== 'ok') {
    return <Alert tone="danger">{errorMessageFor(serverErrorCode(visit))}</Alert>;
  }
  const v = visit.data;
  const hospital = session.hospitalName?.trim() || staffCopy.brand;
  return (
    <>
      <style>{tokenSlipPageCss}</style>
      <article className="token-slip" data-testid="token-slip">
        <p className="token-slip-hospital">
          {hospital}
          <span> · {v.branch.name}</span>
        </p>
        <p className="token-slip-label">{copy.token}</p>
        <p className="token-slip-number" data-testid="token-slip-number">
          {v.token?.label ?? copy.none}
        </p>
        <p className="token-slip-line">
          {v.patient.name} · {v.patient.uhid}
        </p>
        <p className="token-slip-line">
          {copy.doctor} {v.doctor.name} · {formatDateOnly(v.visitDate)}
        </p>
      </article>
    </>
  );
}
