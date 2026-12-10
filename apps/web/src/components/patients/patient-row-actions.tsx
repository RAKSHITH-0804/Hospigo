'use client';

import { Pencil, Plus, Printer } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Menu } from '@/components/ui/menu';
import { staffCopy } from '@/config/staff-copy';
import { newVisitPath } from '@/lib/opd/client';
import { patientsApi } from '@/lib/patients/client';
import { printDirect, printPaths } from '@/lib/print/direct-print';
import type { VisitListResponse } from '@/lib/opd/types';
import { patientPath } from '@/lib/patients/client';
import { cn } from '@/lib/utils';

const copy = staffCopy.patients.search.actions;

type Kind = 'fileLabel' | 'visitToken' | 'feeReceipt';

/**
 * The three icon buttons of a row in the Patients list: a new visit, a print menu (the patient file label, the visit
 * token or the fee receipt, printed directly, no preview page) and the edit page. Every button has its own label.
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
  /** A short message for the list (no visit yet, printing started). */
  onNotice: (text: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  async function print(kind: Kind, close: () => void) {
    close();
    if (kind === 'fileLabel') {
      await printDirect(printPaths.fileLabel(patientId));
      onNotice(copy.printing);
      return;
    }
    setBusy(true);
    const result = await patientsApi<VisitListResponse>(
      `${patientPath(patientId)}/visits?page=1&pageSize=1`,
    );
    setBusy(false);
    if (!result.ok) {
      onNotice(copy.loadError);
      return;
    }
    const last = result.data.items[0];
    if (!last) {
      onNotice(copy.noVisit);
      return;
    }
    await printDirect(
      kind === 'visitToken' ? printPaths.visitToken(last.id) : printPaths.feeReceipt(last.id),
    );
    onNotice(copy.printing);
  }

  const iconButton = 'patient-action-button';
  return (
    <div className="patient-actions" onClick={(event) => event.stopPropagation()}>
      {canWrite ? (
        <Link
          href={newVisitPath(patientId)}
          aria-label={copy.newVisit.replace('{name}', name)}
          className={iconButton}
        >
          <Plus aria-hidden="true" className="patient-action-icon" />
        </Link>
      ) : null}
      <Menu
        label={copy.menuLabel}
        panelClassName="patient-print-menu"
        trigger={(props) => (
          <button
            type="button"
            className={cn(iconButton)}
            aria-label={copy.print.replace('{name}', name)}
            disabled={busy}
            {...props}
          >
            <Printer aria-hidden="true" className="patient-action-icon" />
          </button>
        )}
      >
        {({ close }) => (
          <>
            {(
              [
                ['fileLabel', copy.printFileLabel],
                ['visitToken', copy.printVisitToken],
                ['feeReceipt', copy.printFeeReceipt],
              ] as const
            ).map(([kind, label]) => (
              <button
                key={kind}
                type="button"
                role="menuitem"
                data-menu-item
                className="patient-print-item"
                onClick={() => void print(kind, close)}
              >
                {label}
              </button>
            ))}
          </>
        )}
      </Menu>
      {canWrite ? (
        <Link
          href={`${`/app/patients/${encodeURIComponent(patientId)}`}/edit`}
          aria-label={copy.edit.replace('{name}', name)}
          className={iconButton}
        >
          <Pencil aria-hidden="true" className="patient-action-icon" />
        </Link>
      ) : null}
    </div>
  );
}
