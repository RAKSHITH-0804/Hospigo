import Link from 'next/link';
import { ageText, CLINICAL_STATUS_VARIANT } from '@/components/opd/visit-header';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { factLine, whole } from '@/components/ui/facts';
import { PersonHeader } from '@/components/ui/person-header';
import { TokenChip } from '@/components/ui/token-chip';
import { staffCopy } from '@/config/staff-copy';
import type { ClinicalVisit } from '@/lib/opd/clinical-types';
import { tokenText } from '@/lib/opd/token-label';
import { formatDateOnly, genderLabel } from '@/lib/patients/format';
import { cn } from '@/lib/utils';

const copy = staffCopy.opd.clinical;

/** Who the consultation is about: the patient, then token, doctor, date and status of the visit. */
export function ConsultHeader({
  visit,
  canViewPatient = false,
}: {
  visit: ClinicalVisit;
  /** The person may open the patient record (patients.registry.read). */
  canViewPatient?: boolean;
}) {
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
                label: copy.consult.factToken,
                value: <TokenChip>{tokenText(visit.token.label, visit.status)}</TokenChip>,
              },
            ]
          : []),
        { label: copy.consult.factConsultant, value: visit.doctor.name },
        { label: copy.patient.visitDate, value: formatDateOnly(visit.visitDate) },
        {
          label: copy.consult.factStatus,
          value: (
            <Badge variant={CLINICAL_STATUS_VARIANT[visit.status]}>
              {copy.visitStatus[visit.status]}
            </Badge>
          ),
        },
      ]}
      actions={
        canViewPatient ? (
          <Link
            href={`/app/patients/${encodeURIComponent(p.id)}`}
            className={cn(buttonVariants({ variant: 'outline' }), 'touch-target no-print')}
          >
            {copy.consult.viewProfile}
          </Link>
        ) : undefined
      }
    />
  );
}
