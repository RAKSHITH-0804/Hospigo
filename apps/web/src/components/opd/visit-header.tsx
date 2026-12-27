import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { factLine, whole } from '@/components/ui/facts';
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
export function VisitHeader({ visit }: { visit: ClinicalVisit }) {
  const p = visit.patient;
  return (
    <Card>
      <CardContent className="opd-band">
        <div className="opd-band-person">
          <p className="type-heading font-medium">{p.name}</p>
          <p className="type-label text-muted-foreground">
            {factLine([
              whole(`${copy.patient.uhid} ${p.uhid}`),
              genderLabel(p.gender),
              whole(ageText(p.ageYears)),
            ])}
          </p>
        </div>
        <p className="opd-band-fact">
          <span className="type-small text-muted-foreground">{copy.patient.doctor}</span>
          <span className="type-label-strong">{visit.doctor.name}</span>
        </p>
        <p className="opd-band-fact">
          <span className="type-small text-muted-foreground">{copy.patient.visitDate}</span>
          <span className="type-label-strong">{formatDateOnly(visit.visitDate)}</span>
        </p>
        <div className="opd-band-end">
          {visit.token ? (
            <span className="opd-token type-stat" aria-label={copy.patient.token}>
              {tokenText(visit.token.label, visit.status)}
            </span>
          ) : null}
          <Badge variant={CLINICAL_STATUS_VARIANT[visit.status]}>
            {copy.visitStatus[visit.status]}
          </Badge>
        </div>
      </CardContent>
    </Card>
  );
}
