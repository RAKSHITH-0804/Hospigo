import { Alert } from '@/components/ui/alert';
import type { Metadata } from 'next';
import Link from 'next/link';
import { factLine, whole } from '@/components/ui/facts';
import { buttonVariants } from '@/components/ui/button';
import { PersonHeader } from '@/components/ui/person-header';
import { ageDisplay, EMPTY_VALUE, formatPhoneDisplay, genderLabel } from '@/lib/patients/format';
import { cn } from '@/lib/utils';
import { NewVisitForm } from '@/components/opd/new-visit-form';
import { VisitPaid } from '@/components/opd/visit-paid';
import { EmptyState } from '@/components/states/empty-state';
import { staffCopy } from '@/config/staff-copy';
import { requirePermission } from '@/lib/auth/guards';
import { API_OPD_DOCTORS, API_OPD_PAYMENT_MODES, apiVisitPath } from '@/lib/opd/server';
import type { OpdDoctorsResponse, PaymentModesResponse, VisitView } from '@/lib/opd/types';
import { errorMessageFor } from '@/lib/patients/client';
import { API_PATIENTS, fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import type { PatientDetail } from '@/lib/patients/types';

export const metadata: Metadata = { title: staffCopy.opd.newVisit.title };

export default async function NewVisitPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission('opd.visits.create');
  const { id } = await params;
  const query = (await searchParams) ?? {};
  const savedVisitId = typeof query.visit === 'string' && query.visit ? query.visit : null;

  // Creating a visit also takes the money: both permissions are needed (the API checks again).
  if (!session.permissions?.includes('opd.billing.collect')) {
    return (
      <EmptyState
        title={staffCopy.opd.newVisit.noPermissionTitle}
        description={staffCopy.opd.newVisit.noPermissionDescription}
      />
    );
  }

  // After Take cash this same address carries ?visit=<id>: draw the saved, locked visit (never the form again, so
  // a reload can never bill twice). The visit must belong to the patient in the address.
  if (savedVisitId) {
    const saved = await fetchStaffOnServer<VisitView>(apiVisitPath(savedVisitId));
    if (saved.status === 'ok' && saved.data.patient.id === id) {
      return <VisitPaid visit={saved.data} />;
    }
    if (saved.status === 'ok' || saved.status === 'notFound') {
      return (
        <EmptyState
          title={staffCopy.opd.afterCash.notFoundTitle}
          description={staffCopy.opd.afterCash.notFoundDescription}
        />
      );
    }
    return <Alert tone="danger">{errorMessageFor(serverErrorCode(saved))}</Alert>;
  }

  // Independent first-paint fetches run in parallel.
  const [patient, doctors, modes] = await Promise.all([
    fetchStaffOnServer<PatientDetail>(`${API_PATIENTS}/${encodeURIComponent(id)}`),
    fetchStaffOnServer<OpdDoctorsResponse>(API_OPD_DOCTORS),
    fetchStaffOnServer<PaymentModesResponse>(API_OPD_PAYMENT_MODES),
  ]);

  if (patient.status === 'notFound') {
    return (
      <EmptyState
        title={staffCopy.patients.record.notFoundTitle}
        description={staffCopy.patients.record.notFoundDescription}
      />
    );
  }
  if (patient.status !== 'ok') {
    return <Alert tone="danger">{errorMessageFor(serverErrorCode(patient))}</Alert>;
  }
  if (doctors.status !== 'ok') {
    return (
      <div className="flex flex-col gap-[var(--space-2)]">
        <p className="type-label-strong">{staffCopy.opd.newVisit.doctorsErrorTitle}</p>
        <Alert tone="danger">{errorMessageFor(serverErrorCode(doctors))}</Alert>
      </div>
    );
  }

  if (modes.status !== 'ok') {
    return (
      <div className="flex flex-col gap-[var(--space-2)]">
        <p className="type-label-strong">{staffCopy.opd.newVisit.paymentModesErrorTitle}</p>
        <Alert tone="danger">{errorMessageFor(serverErrorCode(modes))}</Alert>
      </div>
    );
  }
  if (modes.data.items.length === 0 || !modes.data.defaultCode) {
    return <EmptyState title={staffCopy.opd.newVisit.noPaymentModes} />;
  }

  const person = patient.data;
  const age = person.ageYears === null ? EMPTY_VALUE : ageDisplay(person);
  const ageGender = [age, genderLabel(person.gender)].filter((part) => part !== EMPTY_VALUE);
  const phone = formatPhoneDisplay(person.phone);

  return (
    <NewVisitForm
      personCard={
        <PersonHeader
          id={person.id}
          name={person.name}
          line={factLine(
            [person.uhid, ageGender.join(' / ')].filter((part) => part !== '').map(whole),
          )}
          phone={phone === EMPTY_VALUE ? undefined : phone}
          actions={
            <Link
              href={`/app/patients/${encodeURIComponent(person.id)}`}
              className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
            >
              {staffCopy.opd.newVisit.viewProfile}
            </Link>
          }
        />
      }
      patient={{ id: patient.data.id, name: patient.data.name, uhid: patient.data.uhid }}
      doctors={doctors.data.items}
      paymentModes={{
        items: modes.data.items,
        defaultCode: modes.data.defaultCode,
        maxLines: modes.data.maxLines,
      }}
    />
  );
}
