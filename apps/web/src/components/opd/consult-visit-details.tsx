import { ClipboardList, FileText, HeartPulse, Stethoscope } from 'lucide-react';
import { Panel } from '@/components/ui/panel';
import { Stepper, type Step } from '@/components/ui/stepper';
import { DetailsList } from '@/components/ui/workspace';
import { staffCopy } from '@/config/staff-copy';
import { formatClock } from '@/lib/opd/clinical-format';
import type { ClinicalVisit } from '@/lib/opd/clinical-types';
import { tokenText } from '@/lib/opd/token-label';
import { formatDateOnly } from '@/lib/patients/format';

const copy = staffCopy.opd.clinical;
const words = copy.consult;

/** The left rail: the facts of the visit and how far it has come. */
export function ConsultVisitDetails({
  visit,
  vitalsRecorded,
}: {
  visit: ClinicalVisit;
  /** Left out when the person may not read vitals: that step is then not shown. */
  vitalsRecorded?: boolean;
}) {
  const running = visit.status === 'IN_CONSULTATION';
  const completed = visit.status === 'COMPLETED';
  const rows = [
    ...(visit.token
      ? [{ label: words.factToken, value: tokenText(visit.token.label, visit.status) }]
      : []),
    visit.queuedAt
      ? { label: words.visitTime, value: formatClock(new Date(visit.queuedAt)) }
      : { label: copy.patient.visitDate, value: formatDateOnly(visit.visitDate) },
    { label: words.factConsultant, value: visit.doctor.name },
    { label: words.patientId, value: visit.patient.uhid },
  ];
  const steps: Step[] = [
    {
      label: words.stepRegistration,
      detail: words.stepRegistered,
      icon: <ClipboardList />,
      state: 'done',
    },
    ...(vitalsRecorded === undefined
      ? []
      : [
          {
            label: words.stepVitals,
            detail: vitalsRecorded ? words.stepRecorded : words.stepPending,
            icon: <HeartPulse />,
            state: vitalsRecorded ? ('done' as const) : ('todo' as const),
          },
        ]),
    {
      label: words.stepConsultation,
      detail: completed ? words.stepCompleted : running ? words.stepInProgress : words.stepWaiting,
      icon: <Stethoscope />,
      state: completed ? 'done' : running ? 'current' : 'todo',
    },
    { label: words.stepComplete, icon: <FileText />, state: completed ? 'done' : 'todo' },
  ];
  return (
    <Panel title={words.visitDetails} className="consult-panel consult-details">
      <DetailsList rows={rows} />
      {visit.status === 'CANCELLED' ? null : (
        <Stepper steps={steps} current={0} orientation="vertical" />
      )}
    </Panel>
  );
}
