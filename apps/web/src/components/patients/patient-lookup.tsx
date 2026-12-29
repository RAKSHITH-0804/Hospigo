'use client';

import { ChevronRight, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PersonAvatar } from '@/components/ui/person-avatar';
import { Panel, PanelLink } from '@/components/ui/panel';
import { PATIENT_LOOKUP_SIZE, patientsWebConfig } from '@/config/patients';
import { staffCopy } from '@/config/staff-copy';
import { buildListPath, patientsApi } from '@/lib/patients/client';
import { isSearchable } from '@/lib/patients/list-params';
import { ageDisplay, EMPTY_VALUE, genderLabel } from '@/lib/patients/format';
import type { PatientListItem, PatientListResponse } from '@/lib/patients/types';

const copy = staffCopy.patients.form;

/** "F · 26 y · UHID", with only the parts the record has. */
function detailOf(patient: PatientListItem): string {
  return [
    genderLabel(patient.gender),
    patient.ageYears === null ? EMPTY_VALUE : ageDisplay(patient),
    patient.uhid,
  ]
    .filter((part) => part && part !== EMPTY_VALUE)
    .join(' · ');
}

/**
 * Beside the registration form: the latest patients, and a search, so someone who is already registered is
 * found before being registered again. The first list comes with the page; typing searches the same list.
 */
export function PatientLookup({ recent }: { recent: readonly PatientListItem[] }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<readonly PatientListItem[] | null>(null);
  const q = text.trim();

  useEffect(() => {
    if (!q || !isSearchable(q, patientsWebConfig.searchMinLength)) {
      setFound(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void patientsApi<PatientListResponse>(
        buildListPath({ sort: '', page: 1, pageSize: PATIENT_LOOKUP_SIZE, q }),
        { signal: controller.signal },
      ).then((response) => {
        if (!controller.signal.aborted && response.ok) {
          setFound(response.data.items);
        }
      });
    }, patientsWebConfig.searchDebounceMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  const rows = found ?? recent;

  return (
    <Panel
      title={copy.lookupTitle}
      action={<PanelLink href="/app/patients">{copy.lookupViewAll}</PanelLink>}
      className="patient-lookup"
      testId="patient-lookup"
    >
      <div className="patient-lookup-search">
        <Search aria-hidden="true" />
        <input
          type="search"
          aria-label={copy.lookupLabel}
          placeholder={copy.lookupPlaceholder}
          maxLength={patientsWebConfig.searchMaxLength}
          autoComplete="off"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      {rows.length === 0 ? (
        <p role="status" className="ui-empty-compact">
          {copy.lookupNone}
        </p>
      ) : (
        <ul className="patient-lookup-list">
          {rows.map((patient) => (
            <li key={patient.id}>
              <Link
                href={`/app/patients/${encodeURIComponent(patient.id)}`}
                className="patient-lookup-row"
              >
                <PersonAvatar id={patient.id} name={patient.name} />
                <span className="ui-two-line">
                  <strong>{patient.name}</strong>
                  <small>{detailOf(patient)}</small>
                </span>
                <ChevronRight aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
