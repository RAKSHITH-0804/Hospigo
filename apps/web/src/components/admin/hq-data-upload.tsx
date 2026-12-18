'use client';

import { useEffect, useState } from 'react';
import { HqSection } from '@/components/admin/hq-section';
import { ImportsScreen } from '@/components/settings/imports-screen';
import { Badge } from '@/components/ui/badge';
import { staffCopy } from '@/config/staff-copy';
import { HQ_IMPORT_TYPES, type ImportType } from '@/lib/imports/types';
import { patientsApi } from '@/lib/patients/client';

const copy = staffCopy.admin.hq;

type Readiness = {
  types: string[];
  counts: {
    staff: number;
    doctors: number;
    doctorFees: number;
    tests: number;
    scans: number;
    medicines: number;
    suppliers: number;
  };
  modules: string[];
};

/** The upload order of a new hospital: who works there first, then what they charge, then scans and medicines. */
const ORDER = [
  { key: 'staff', type: 'STAFF', count: 'staff' },
  { key: 'doctorFees', type: 'DOCTOR_FEES', count: 'doctorFees' },
  { key: 'tests', type: 'TESTS', count: 'tests' },
  { key: 'scans', type: 'RADIOLOGY_SCANS', count: 'scans' },
  { key: 'medicines', type: 'MEDICINES', count: 'medicines' },
  { key: 'suppliers', type: 'SUPPLIERS', count: 'suppliers' },
] as const;

/**
 * Indigo's "Data upload" for one hospital: the same Excel upload as the hospital's own screen (template, preview,
 * problems, approve and post), run by an Indigo person. Master data only. The numbers shown are counts of what the
 * hospital already holds; nothing about a patient is read.
 */
export function HqDataUpload({
  hospitalId,
  canUpload,
}: {
  hospitalId: string;
  canUpload: boolean;
}) {
  const base = `/api/staff/indigo/hospitals/${encodeURIComponent(hospitalId)}/imports`;
  const [ready, setReady] = useState<Readiness | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!canUpload) {
      return undefined;
    }
    let stopped = false;
    void patientsApi<Readiness>(`${base}/readiness`).then((result) => {
      if (stopped) {
        return;
      }
      if (result.ok) {
        setReady(result.data);
      } else {
        setFailed(true);
      }
    });
    return () => {
      stopped = true;
    };
  }, [base, canUpload]);

  if (!canUpload) {
    return (
      <HqSection title={copy.tabUpload} description={copy.uploadDescription}>
        <p className="type-small text-muted-foreground">{copy.uploadNoAccess}</p>
      </HqSection>
    );
  }
  if (failed) {
    return (
      <HqSection title={copy.tabUpload} description={copy.uploadDescription}>
        <p role="alert" className="type-small">
          {copy.uploadLoadError}
        </p>
      </HqSection>
    );
  }
  if (!ready) {
    return (
      <HqSection title={copy.tabUpload} description={copy.uploadDescription}>
        <p role="status" className="type-small text-muted-foreground">
          {copy.termsLoading}
        </p>
      </HqSection>
    );
  }

  const offered = HQ_IMPORT_TYPES.filter((t) => ready.types.includes(t)) as ImportType[];
  const warning = (step: (typeof ORDER)[number]): string | null => {
    if (step.type === 'DOCTOR_FEES' && ready.counts.doctors === 0) {
      return copy.uploadWarnDoctors;
    }
    if (step.type === 'RADIOLOGY_SCANS' && !ready.modules.includes('RADIOLOGY')) {
      return copy.uploadWarnModule.replace('{module}', copy.moduleNames.RADIOLOGY!);
    }
    if (
      (step.type === 'MEDICINES' || step.type === 'SUPPLIERS') &&
      !ready.modules.includes('PHARMACY')
    ) {
      return copy.uploadWarnModule.replace('{module}', copy.moduleNames.PHARMACY!);
    }
    if (step.type === 'TESTS' && !ready.modules.includes('OPD')) {
      return copy.uploadWarnModule.replace('{module}', copy.moduleNames.OPD!);
    }
    return null;
  };

  return (
    <div className="flex flex-col gap-[var(--sp-3)]">
      <HqSection title={copy.uploadOrderTitle} description={copy.uploadOrderHint}>
        <ol className="hq-upload-order">
          {ORDER.map((step, index) => {
            const available = ready.types.includes(step.type);
            const count = ready.counts[step.count];
            const warn = available ? warning(step) : null;
            return (
              <li key={step.key} className="hq-upload-step">
                <span className="hq-upload-step-no" aria-hidden="true">
                  {index + 1}
                </span>
                <div className="flex flex-col">
                  <span className="type-label-strong">{copy.uploadSteps[step.key]}</span>
                  {warn ? (
                    <span className="type-small text-destructive" role="status">
                      {warn}
                    </span>
                  ) : null}
                </div>
                <span className="hq-upload-step-state">
                  {!available ? (
                    <Badge variant="neutral">{copy.uploadNotYet}</Badge>
                  ) : count > 0 ? (
                    <Badge variant="success">
                      {copy.uploadThere.replace('{n}', String(count))}
                    </Badge>
                  ) : (
                    <Badge variant="warning">{copy.uploadNothing}</Badge>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </HqSection>
      <ImportsScreen
        initial={null}
        initialErrorCode={null}
        allowPrices
        onlyTypes={offered}
        base={base}
      />
    </div>
  );
}
