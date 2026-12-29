'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { PrintMenu } from '@/components/print/print-menu';
import { staffCopy } from '@/config/staff-copy';
import { newVisitPath } from '@/lib/opd/client';
import { cn } from '@/lib/utils';

const copy = staffCopy.patients.search.actions;

/**
 * The buttons of a row in the Patients list: a new visit, the Print drop-down (the patient file label or the fee
 * receipt of the last visit, printed directly, no preview page) and "Edit". Every button has its own label. The drop-down floats over the page, so it never changes the height of the row.
 */
export function PatientRowActions({
  patientId,
  name,
  canWrite,
  onNotice,
}: {
  patientId: string;
  name: string;
  canWrite: boolean;
  /** A short message for the list (sent to the printer, could not load). */
  onNotice: (text: string) => void;
}) {
  const iconButton = 'patient-action-button';
  return (
    <div className="patient-actions" onClick={(event) => event.stopPropagation()}>
      {canWrite ? (
        <Link
          href={newVisitPath(patientId)}
          aria-label={copy.newVisit.replace('{name}', name)}
          title={copy.newVisit.replace('{name}', name)}
          className={iconButton}
        >
          <Plus aria-hidden="true" className="patient-action-icon" />
        </Link>
      ) : null}
      <PrintMenu patientId={patientId} name={name} variant="icon" onNotice={onNotice} />
      {canWrite ? (
        <Link
          href={`/app/patients/${encodeURIComponent(patientId)}/edit`}
          aria-label={copy.edit.replace('{name}', name)}
          title={copy.edit.replace('{name}', name)}
          className={cn(iconButton, 'patient-action-text')}
        >
          {staffCopy.patients.record.editAction}
        </Link>
      ) : null}
    </div>
  );
}
