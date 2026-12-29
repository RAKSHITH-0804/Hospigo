import type { ReactNode } from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { factLine, whole } from '@/components/ui/facts';
import { PersonHeader } from '@/components/ui/person-header';
import { staffCopy } from '@/config/staff-copy';
import type { ClinicalVisit, ClinicalVisitStatus } from '@/lib/opd/clinical-types';
import { fill } from '@/lib/opd/clinical-format';
import { EMPTY_VALUE, formatDateOnly, genderLabel } from '@/lib/patients/format';
import { tokenText } from '@/lib/opd/token-label';

const copy = staffCopy.opd.clinical;

export const CLINICAL_STATUS_VARIANT: Record<ClinicalVisitStatus, BadgeVariant> = {
  AWAITING_PAYMENT: 'warning',
  WAITING: 'warning',
  IN_CONSULTATION: 'info',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
};

export function ageText(ageYears: number | null): string {
  return ageYears === null ? EMPTY_VALUE : fill(copy.patient.ageYears, { age: ageYears });
}

/** Patient, token, doctor and status of one visit (shared by the vitals and consultation screens). */
export function VisitHeader({ visit, actions }: { visit: ClinicalVisit; actions?: ReactNode }) {
  const p = visit.patient;
  return (
    <PersonHeader
      id={p.id}
      name={p.name}
      line={factLine([
        whole(`${copy.patient.uhid} ${p.uhid}`),
        genderLabel(p.gender),
        whole(ageText(p.ageYears)),
      ])}
      facts={[
        ...(visit.token
          ? [
              {
                label: copy.patient.token,
                value: (
                  <span className="ui-token tone-blue" aria-label={copy.patient.token}>
                    {tokenText(visit.token.label, visit.status)}
                  </span>
                ),
              },
            ]
          : []),
        { label: copy.patient.doctor, value: visit.doctor.name },
        { label: copy.patient.visitDate, value: formatDateOnly(visit.visitDate) },
        {
          label: copy.queue.colStatus,
          value: (
            <Badge variant={CLINICAL_STATUS_VARIANT[visit.status]}>
              {copy.visitStatus[visit.status]}
            </Badge>
          ),
        },
      ]}
      actions={actions}
    />
  );
}
