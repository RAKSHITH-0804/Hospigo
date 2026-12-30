'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { SearchBox } from '@/components/ui/search-box';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { ABORTED_CODE } from '@/lib/patients/client';
import {
  raiseReportReview,
  REPORT_REVIEW_SEARCH,
  searchReportReviewCandidates,
  type ReportReviewCandidate,
} from '@/lib/radiology/report-review';

const copy = staffCopy.opd.reportReview;

type Outcome = { kind: 'added' } | { kind: 'refused'; text: string };

function refusalText(reason: string | undefined): string {
  if (reason === 'NO_RECENT_CONSULTATION') return copy.notFree;
  if (reason === 'ALREADY_RAISED') return copy.alreadyRaised;
  if (reason === 'NO_REPORT_READY') return copy.noReport;
  return copy.startFailed;
}

/**
 * "Report review for a patient" (a window, no page of its own): the reception or a nurse finds a patient who is back with a
 * ready scan report and starts a Report review visit for the doctor of the earlier visit. It shows only that a report is
 * ready (never the report or the scan). A patient with no recent paid consultation gets no free review; the window says to
 * raise a normal paid visit. The API checks every rule again.
 */
export function ReportReviewDialog({
  onClose,
  onRaised,
  presetQuery = '',
}: {
  onClose: () => void;
  onRaised?: (visitId: string) => void;
  /** Opens with this search already typed (a UHID, from the patient page or the status list). */
  presetQuery?: string;
}) {
  const [query, setQuery] = useState(presetQuery);
  const [items, setItems] = useState<ReportReviewCandidate[] | null>(null);
  const [searchError, setSearchError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});

  useEffect(() => {
    if (query.trim().length < REPORT_REVIEW_SEARCH.minChars) {
      setItems(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void searchReportReviewCandidates(query, controller.signal).then((result) => {
        if (result.ok) {
          setItems(result.data.items);
          setSearchError(false);
        } else if (result.code !== ABORTED_CODE) {
          setSearchError(true);
        }
      });
    }, REPORT_REVIEW_SEARCH.delayMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  async function start(c: ReportReviewCandidate) {
    setBusyId(c.patient.id);
    const result = await raiseReportReview({
      patientId: c.patient.id,
      orderingVisitId: c.orderingVisitId,
    });
    setBusyId(null);
    if (result.ok) {
      setOutcomes((o) => ({ ...o, [c.patient.id]: { kind: 'added' } }));
      onRaised?.(result.data.visitId);
      return;
    }
    setOutcomes((o) => ({
      ...o,
      [c.patient.id]: { kind: 'refused', text: refusalText(result.reason) },
    }));
  }

  return (
    <Modal
      title={copy.title}
      onClose={onClose}
      footer={
        <Button type="button" variant="outline" className="touch-target" onClick={onClose}>
          {staffCopy.modal.close}
        </Button>
      }
    >
      <div className="flex flex-col gap-[var(--space-3)]">
        <p className="type-small text-muted-foreground">{copy.description}</p>
        <SearchBox
          label={copy.searchLabel}
          placeholder={copy.searchPlaceholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query.trim().length < REPORT_REVIEW_SEARCH.minChars ? (
          <p className="type-small text-muted-foreground">{copy.searchHint}</p>
        ) : null}
        {searchError ? <Alert tone="danger">{copy.searchError}</Alert> : null}
        {items && items.length === 0 ? (
          <p className="type-label text-muted-foreground" role="status">
            {copy.none}
          </p>
        ) : null}
        {items && items.length > 0 ? (
          <ul className="flex flex-col gap-[var(--space-2)]">
            {items.map((c) => {
              const outcome = outcomes[c.patient.id];
              return (
                <li
                  key={c.patient.id}
                  className="flex flex-wrap items-center justify-between gap-[var(--space-3)]"
                >
                  <div className="flex flex-col">
                    <span className="type-label-strong">{c.patient.name}</span>
                    <span className="type-small text-muted-foreground">
                      {c.patient.uhid}
                      {c.doctorName ? ` · ${fill(copy.withDoctor, { doctor: c.doctorName })}` : ''}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-[var(--space-2)]">
                    <Badge variant="success">{copy.reportReady}</Badge>
                    {outcome?.kind === 'added' ? (
                      <span className="type-label" role="status">
                        {copy.added}
                      </span>
                    ) : c.eligible && outcome?.kind !== 'refused' ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId !== null}
                        aria-label={fill(copy.startLabel, { name: c.patient.name })}
                        onClick={() => void start(c)}
                      >
                        {busyId === c.patient.id ? copy.starting : copy.start}
                      </Button>
                    ) : (
                      <span className="type-small text-muted-foreground" role="status">
                        {outcome?.kind === 'refused'
                          ? outcome.text
                          : refusalText(c.reason ?? undefined)}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </Modal>
  );
}

/** The button that opens the Report review window. `onRaised` runs after a review was started (the page refreshes its list). */
export function ReportReviewButton({
  onRaised,
  presetQuery,
  variant = 'outline',
  size,
  className,
}: {
  onRaised?: (visitId: string) => void;
  presetQuery?: string;
  variant?: 'default' | 'outline';
  size?: 'default' | 'sm';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className ?? 'touch-target'}
        onClick={() => setOpen(true)}
      >
        {copy.open}
      </Button>
      {open ? (
        <ReportReviewDialog
          presetQuery={presetQuery}
          onClose={() => setOpen(false)}
          onRaised={onRaised}
        />
      ) : null}
    </>
  );
}
