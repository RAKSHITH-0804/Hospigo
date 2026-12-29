'use client';

import { useState } from 'react';
import { InkSvg } from '@/components/opd/ink-svg';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { formatDateOnly } from '@/lib/patients/format';
import { patientsApi } from '@/lib/patients/client';
import { visitSummaryRoute, type VisitSummary } from '@/lib/patients/visit-summary';

const copy = staffCopy.opd.consultationSummary;

type State =
  { phase: 'loading' } | { phase: 'error'; message: string } | { phase: 'ok'; data: VisitSummary };

function Block({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-[var(--space-1)]">
      <h3 className="type-label-strong">{label}</h3>
      {children}
    </section>
  );
}

/** One note block: the pen writing drawn from its strokes when it was written with the pen, otherwise the text. */
function NoteBlock({
  field,
  text,
  ink,
}: {
  field: 'complaints' | 'diagnosis' | 'advice';
  text: string | null;
  ink: VisitSummary['ink'];
}) {
  const label = copy.fields[field];
  const doc = ink[field];
  if (!doc && !text) return null;
  return (
    <Block label={label}>
      {doc ? (
        <div className="ink-scroll" tabIndex={0}>
          <InkSvg
            doc={doc}
            label={fill(copy.penLabel, { field: label.toLowerCase() })}
            className="w-full"
          />
        </div>
      ) : null}
      {text ? <p className="type-small whitespace-pre-wrap">{text}</p> : null}
    </Block>
  );
}

function Summary({ data }: { data: VisitSummary }) {
  const c = data.consultation;
  const nothing =
    !data.receptionSymptoms &&
    !c.complaints &&
    !c.diagnosis &&
    !c.advice &&
    !c.followUpDate &&
    data.prescription.length === 0 &&
    data.tests.length === 0 &&
    Object.keys(data.ink).length === 0;
  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      <p className="type-small text-muted-foreground">
        {fill(copy.headLine, { doctor: data.doctor.name, branch: data.branch.name })}
        {data.visitType === 'REPORT_REVIEW' ? ` · ${copy.reportReview}` : ''}
        {c.amended ? ` · ${copy.amended}` : ''}
      </p>
      {data.receptionSymptoms ? (
        <Block label={copy.fields.receptionSymptoms}>
          <p className="type-small whitespace-pre-wrap">{data.receptionSymptoms}</p>
        </Block>
      ) : null}
      <NoteBlock field="complaints" text={c.complaints} ink={data.ink} />
      <NoteBlock field="diagnosis" text={c.diagnosis} ink={data.ink} />
      <NoteBlock field="advice" text={c.advice} ink={data.ink} />
      {data.prescription.length > 0 ? (
        <Block label={copy.fields.prescription}>
          <ul className="type-small flex flex-col gap-[var(--space-1)]">
            {data.prescription.map((row, index) => (
              <li key={`${row.medicineName}-${index}`}>
                {fill(copy.medicineLine, {
                  name: row.medicineName,
                  dose: row.dose,
                  frequency: row.frequency,
                  duration: row.duration,
                })}
              </li>
            ))}
          </ul>
        </Block>
      ) : null}
      {data.tests.length > 0 ? (
        <Block label={copy.fields.tests}>
          <ul className="type-small flex flex-col gap-[var(--space-1)]">
            {data.tests.map((t, index) => (
              <li key={`${t.name}-${index}`}>
                {t.name} · {copy.testStatus[t.status] ?? t.status}
              </li>
            ))}
          </ul>
        </Block>
      ) : null}
      {c.followUpDate ? (
        <Block label={copy.fields.followUpDate}>
          <p className="type-small">{formatDateOnly(c.followUpDate)}</p>
        </Block>
      ) : null}
      {nothing ? <p className="type-small text-muted-foreground">{copy.none}</p> : null}
    </div>
  );
}

/**
 * The "View" button of the Consultation column on the Visits tab. It loads the read-only summary only when pressed (the API
 * writes every read to the access log) and shows it in a window, so the patient page stays as it is. It works for every
 * kind of completed visit, a normal visit and a Report review visit alike.
 */
export function ConsultationViewButton({
  patientId,
  visitId,
  visitDate,
}: {
  patientId: string;
  visitId: string;
  visitDate: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ phase: 'loading' });
  const date = formatDateOnly(visitDate);

  async function load() {
    setState({ phase: 'loading' });
    const result = await patientsApi<VisitSummary>(visitSummaryRoute(patientId, visitId));
    if (result.ok) {
      setState({ phase: 'ok', data: result.data });
      return;
    }
    setState({
      phase: 'error',
      message:
        result.status === 403 || result.status === 404
          ? copy.notAvailable
          : result.status === 409
            ? copy.notCompleted
            : copy.loadError,
    });
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={fill(copy.viewLabel, { date })}
        onClick={() => {
          setOpen(true);
          void load();
        }}
      >
        {copy.view}
      </Button>
      {open ? (
        <Modal
          title={fill(copy.title, { date })}
          onClose={() => setOpen(false)}
          footer={
            <Button
              type="button"
              variant="outline"
              className="touch-target"
              onClick={() => setOpen(false)}
            >
              {copy.close}
            </Button>
          }
        >
          {state.phase === 'loading' ? <p className="type-label">{copy.loading}</p> : null}
          {state.phase === 'error' ? (
            <div className="flex flex-col items-start gap-[var(--space-2)]">
              <Alert tone="danger">{state.message}</Alert>
              <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
                {copy.retry}
              </Button>
            </div>
          ) : null}
          {state.phase === 'ok' ? <Summary data={state.data} /> : null}
        </Modal>
      ) : null}
    </>
  );
}
