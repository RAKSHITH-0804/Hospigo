'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { VisitHeader } from '@/components/opd/visit-header';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { VitalTile, VitalTiles } from '@/components/ui/vital-tile';
import { staffCopy } from '@/config/staff-copy';
import { recordVitals } from '@/lib/opd/clinical-client';
import { fill, formatDateTime } from '@/lib/opd/clinical-format';
import type { ClinicalVisit, VitalsField, VitalsReadingView } from '@/lib/opd/clinical-types';
import { opdErrorMessageFor } from '@/lib/opd/client';
import { isCorrection, planVitals, type VitalsDraft } from '@/lib/opd/vitals-plan';
import { cn } from '@/lib/utils';

const copy = staffCopy.opd.clinical.vitals;

/** The usual range of a field as words, an open end shown as three dots. */
function rangeOf(field: VitalsField): string {
  return `${field.warnMin ?? '…'} – ${field.warnMax ?? '…'}`;
}

/** True when the typed number is below the lowest or above the highest usual value (warn only, never blocks). */
function outsideRange(field: VitalsField, text: string): boolean {
  const t = text.trim();
  if (
    field.valueKind !== 'NUMBER' ||
    t === '' ||
    (field.warnMin === null && field.warnMax === null)
  ) {
    return false;
  }
  const n = Number(t);
  if (!Number.isFinite(n)) {
    return false;
  }
  return (
    (field.warnMin !== null && n < field.warnMin) || (field.warnMax !== null && n > field.warnMax)
  );
}

/**
 * Record and correct the vitals of one visit. A blank box is skipped, a value equal to the
 * current reading is skipped, and changing an existing reading asks for a reason (the old reading
 * stays in the history). Nothing is sent until every typed value is valid; the API checks again.
 */
export function VitalsForm({
  visit,
  fields,
  initial,
  canWrite,
  locked = false,
  backHref,
  canViewProfile = false,
}: {
  visit: ClinicalVisit;
  fields: VitalsField[];
  initial: VitalsReadingView[];
  canWrite: boolean;
  /** The consultation is completed: the readings can only be looked at. */
  locked?: boolean;
  backHref: string;
  /** May open the patient record (patients.registry.read). */
  canViewProfile?: boolean;
}) {
  const [readings, setReadings] = useState<VitalsReadingView[]>(initial);
  const [drafts, setDrafts] = useState<Record<string, VitalsDraft>>({});
  const [showProblems, setShowProblems] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // A ref (not state) so two clicks in the same moment still send one request.
  const inFlight = useRef(false);

  const current = new Map(readings.map((r) => [r.code, r]));
  const plan = planVitals(fields, drafts, readings);

  function setDraft(code: string, patch: Partial<VitalsDraft>) {
    setNotice(null);
    setError(null);
    setDrafts((d) => ({ ...d, [code]: { value: '', reason: '', ...d[code], ...patch } }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current) {
      return;
    }
    setError(null);
    setNotice(null);
    if (Object.keys(plan.problems).length > 0) {
      setShowProblems(true);
      return;
    }
    if (!plan.ok) {
      setError(copy.nothingToSave);
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    const result = await recordVitals(visit.id, plan.readings);
    inFlight.current = false;
    setSubmitting(false);
    if (!result.ok) {
      setError(opdErrorMessageFor(result.code));
      return;
    }
    setReadings(result.data.fields);
    setDrafts({});
    setShowProblems(false);
    setNotice(copy.saved);
  }

  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <Link
            href={backHref}
            className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
          >
            <ArrowLeft aria-hidden="true" className="size-[var(--size-icon-menu)]" />
            {copy.backToQueue}
          </Link>
        }
      />
      <VisitHeader
        visit={visit}
        actions={
          canViewProfile ? (
            <Link
              href={`/app/patients/${encodeURIComponent(visit.patient.id)}`}
              className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
            >
              {copy.viewProfile}
            </Link>
          ) : undefined
        }
      />
      {fields.length === 0 ? (
        <EmptyState title={copy.noFieldsTitle} description={copy.noFieldsDescription} />
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-[var(--gap-block)]" noValidate>
          <Panel title={copy.title}>
            {canWrite ? null : (
              <p className="opd-vitals-note">{locked ? copy.lockedNote : copy.readOnlyNote}</p>
            )}
            <VitalTiles className="vitals-grid">
              {fields.map((field) => {
                const existing = current.get(field.code);
                const draft = drafts[field.code] ?? { value: '', reason: '' };
                const problem = showProblems ? plan.problems[field.code] : undefined;
                const needsReason = isCorrection(field, draft.value, existing);
                const flag = existing?.outOfRange ? (
                  <Badge variant="danger">{copy.outOfRange}</Badge>
                ) : null;
                const history =
                  existing && existing.history.length > 1 ? (
                    <details>
                      <summary className="opd-vital-history">{copy.history}</summary>
                      <ul className="stack-tight">
                        {existing.history.map((h) => (
                          <li key={h.version} className="type-small">
                            {fill(copy.historyEntry, {
                              version: h.version,
                              value: h.value,
                              who: h.recordedBy.name,
                            })}{' '}
                            <span>{formatDateTime(h.recordedAt)}</span>
                            {h.correctionReason
                              ? ` · ${fill(copy.historyReason, { reason: h.correctionReason })}`
                              : ''}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null;
                if (!canWrite) {
                  return (
                    <VitalTile
                      key={field.code}
                      label={field.name}
                      value={existing ? existing.value : copy.notRecorded}
                      unit={existing?.unit || undefined}
                      footer={
                        flag || history ? (
                          <>
                            {flag}
                            {history}
                          </>
                        ) : undefined
                      }
                    />
                  );
                }
                return (
                  <VitalTile key={field.code} label={field.name}>
                    <InputField
                      hideLabel
                      label={`${field.name}: ${copy.newValue}`}
                      placeholder={existing ? undefined : copy.notRecorded}
                      inputMode={field.valueKind === 'NUMBER' ? 'decimal' : 'text'}
                      autoComplete="off"
                      value={drafts[field.code]?.value ?? existing?.value ?? ''}
                      error={problem === 'INVALID' ? copy.invalidValue : undefined}
                      onChange={(e) => setDraft(field.code, { value: e.target.value })}
                    />
                    {field.unit ? <span className="ui-vital-unit">{field.unit}</span> : null}
                    {flag}
                    {outsideRange(field, draft.value) ? (
                      <p className="type-small" role="status">
                        <Badge variant="warning">{copy.outOfRange}</Badge>{' '}
                        {fill(copy.outOfRangeTyped, { range: rangeOf(field) })}
                      </p>
                    ) : null}
                    {needsReason ? (
                      <InputField
                        label={`${field.name}: ${copy.reason}`}
                        hint={copy.reasonHint}
                        autoComplete="off"
                        value={draft.reason}
                        error={problem === 'REASON' ? copy.needsReason : undefined}
                        onChange={(e) => setDraft(field.code, { reason: e.target.value })}
                      />
                    ) : null}
                    {history}
                  </VitalTile>
                );
              })}
            </VitalTiles>
            {error ? (
              <p role="alert" className="opd-vitals-note text-destructive">
                {error}
              </p>
            ) : null}
            {notice ? (
              <p role="status" className="opd-vitals-note">
                {notice}
              </p>
            ) : null}
          </Panel>
          <div className="opd-form-foot">
            <Link
              href={backHref}
              className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
            >
              {copy.cancel}
            </Link>
            {canWrite ? (
              <Button type="submit" className="touch-target" disabled={submitting}>
                {submitting ? copy.saving : copy.save}
              </Button>
            ) : null}
          </div>
        </form>
      )}
    </div>
  );
}
