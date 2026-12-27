'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ConsultAddenda } from '@/components/opd/consult-addenda';
import { ConsultAmendPanel } from '@/components/opd/consult-amend-panel';
import { ConsultNoteFields, type NoteMode } from '@/components/opd/consult-note-fields';
import {
  PrescriptionEditor,
  type MedicineSearchSettings,
} from '@/components/opd/prescription-editor';
import { TestsBox, type TestsSearchSettings } from '@/components/opd/tests-box';
import { VisitHeader } from '@/components/opd/visit-header';
import { VitalsSummary } from '@/components/opd/vitals-summary';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { factLine, whole } from '@/components/ui/facts';
import { PageHeader } from '@/components/ui/page-header';
import { PenWritingPage } from '@/components/opd/pen-writing-page';
import { DirectPrintButton } from '@/components/print/direct-print-button';
import { showWholeField } from '@/lib/show-whole-field';
import { printPaths } from '@/lib/print/direct-print';
import { penConfig } from '@/config/pen';
import { staffCopy } from '@/config/staff-copy';
import {
  completeConsultation,
  convertInkAgain,
  loadInkStatus,
  saveInk,
  saveNote,
  savePrescription,
  startConsultation,
  vitalsPath,
} from '@/lib/opd/clinical-client';
import { fill, formatClock } from '@/lib/opd/clinical-format';
import { hasWriting, type InkColumn, type InkDoc, type InkViewMap } from '@/lib/opd/ink';
import type {
  AddendumView,
  ClinicalVisit,
  ConsultationResponse,
  VitalsReadingView,
} from '@/lib/opd/clinical-types';
import { opdErrorMessageFor } from '@/lib/opd/client';
import { ageDisplay, genderLabel } from '@/lib/patients/format';
import { canCompleteNote, noteFromView, noteToBody, type NoteDraft } from '@/lib/opd/note-draft';
import { emptyRxRow, rxFromView, toRxPayload, type RxDraft } from '@/lib/opd/prescription-draft';
import {
  addChip,
  chipIds,
  chipsFromOrders,
  mergeServer,
  removeChip,
  testsKey,
  type TestChip,
} from '@/lib/opd/tests-draft';
import { saveTestOrders } from '@/lib/opd/tests-client';
import type { OrderView, TestItem } from '@/lib/opd/tests-types';
import { useAutosave, type SaveResult } from '@/lib/opd/use-autosave';
import { cn } from '@/lib/utils';

const copy = staffCopy.opd.clinical.consult;

export type ConsultSettings = MedicineSearchSettings & {
  autosaveSeconds: number;
  calendarWeekStart: number;
  followUpQuickDays: readonly number[];
  /** Tests box search settings; the box is shown only when these are given. */
  testsSearch?: TestsSearchSettings;
};

/**
 * The doctor's consultation screen. While the consultation runs (IN_CONSULTATION) the note and
 * the prescription are editable and are SAVED AUTOMATICALLY a few seconds after the last keystroke
 * (the doctor can still click "Save draft"). "Complete" waits for any save in progress, saves the
 * latest text, then completes; unfinished medicine rows block it (nothing is dropped silently).
 * A completed consultation is read-only; corrections are addenda. The API enforces all of it.
 */
export function ConsultScreen({
  initial,
  vitals,
  canWrite,
  canRecordVitals,
  canAmend = false,
  initialTests = [],
  canOrderTests = false,
  canCheckStock = false,
  settings,
  backHref,
  children,
}: {
  initial: ConsultationResponse;
  vitals: VitalsReadingView[];
  canWrite: boolean;
  canRecordVitals: boolean;
  /** An Admin may change a completed note as a new version (permission opd.notes.amend). */
  canAmend?: boolean;
  /** The tests already ordered for this visit (doctors with the ordering permission). */
  initialTests?: OrderView[];
  canOrderTests?: boolean;
  /** Pharmacy is on and the doctor holds pharmacy.stock.check: the prescription box shows the stock in this branch. */
  canCheckStock?: boolean;
  settings: ConsultSettings;
  backHref: string;
  /** The server-rendered "previous visits" section. */
  children?: ReactNode;
}) {
  const [visit, setVisit] = useState<ClinicalVisit>(initial.visit);
  const [note, setNote] = useState<NoteDraft>(() => noteFromView(initial.consultation));
  // The prescription always starts with one empty line, ready for typing (empty lines are ignored).
  const [rows, setRows] = useState<RxDraft[]>(() => {
    const saved = rxFromView(initial.prescription);
    return saved.length > 0 ? saved : [emptyRxRow(1)];
  });
  const [addenda, setAddenda] = useState<AddendumView[]>(initial.addenda);
  const [versions, setVersions] = useState(initial.versions ?? []);
  // the prescription as stored (the amend form starts from it and is rebuilt after each change)
  const [rxView, setRxView] = useState(initial.prescription);
  const [noteView, setNoteView] = useState(initial.consultation);
  const [tests, setTests] = useState<TestChip[]>(() => chipsFromOrders(initialTests));
  const testsRef = useRef(tests);
  testsRef.current = tests;
  // pen writing: how each block was filled, the writing page that is open, and what it is doing
  const [mode, setMode] = useState<NoteMode>('type');
  const [ink, setInk] = useState<InkViewMap>(() => initial.ink ?? {});
  const inkRef = useRef(ink);
  inkRef.current = ink;
  const [writing, setWriting] = useState<{
    column: InkColumn;
    initial: InkDoc | null;
    onSave: (doc: InkDoc) => Promise<string | null>;
  } | null>(null);
  const [inkSaving, setInkSaving] = useState(false);
  const [inkError, setInkError] = useState<string | null>(null);
  const handwriting = initial.handwriting ?? { conversionOn: false, allowMouse: false };
  const [revision, setRevision] = useState(0);
  const [starting, setStarting] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const pointerDown = useRef(false);

  // A box that takes focus is brought wholly above the pinned bar. After a press, only once the press has
  // ended: moving the page under a held pointer would select text.

  // The save bar is pinned to the bottom of the screen. Its real height is published as a CSS variable
  // (--consult-bar-height) so the page keeps that much room under the last field and a field that
  // takes focus scrolls clear of the bar, whatever its height is (a message or a phone width changes it).
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || typeof ResizeObserver === 'undefined') {
      return;
    }
    const root = document.documentElement;
    const publish = () => root.style.setProperty('--consult-bar-height', `${bar.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--consult-bar-height');
    };
  }, []);
  const [actionError, setActionError] = useState<string | null>(null);
  const startInFlight = useRef(false);
  const completeInFlight = useRef(false);
  const nextRowId = useRef(Math.max(initial.prescription.length + 1, 2));
  const savedNote = useRef(JSON.stringify(noteToBody(noteFromView(initial.consultation))));
  const savedRx = useRef(JSON.stringify(toRxPayload(rxFromView(initial.prescription)).items));
  const savedTests = useRef(testsKey(chipsFromOrders(initialTests)));

  const editable = canWrite && visit.status === 'IN_CONSULTATION';
  const completed = visit.status === 'COMPLETED';
  const { incomplete } = toRxPayload(rows);

  /** Sends only what differs from what the server already holds. */
  const saveAll = useCallback(async (): Promise<SaveResult> => {
    const noteBody = noteToBody(note);
    const noteJson = JSON.stringify(noteBody);
    if (noteJson !== savedNote.current) {
      const result = await saveNote(visit.id, noteBody);
      if (!result.ok) {
        return { ok: false, code: result.code };
      }
      savedNote.current = noteJson;
    }
    const { items } = toRxPayload(rows);
    const rxJson = JSON.stringify(items);
    if (rxJson !== savedRx.current) {
      const result = await savePrescription(visit.id, items);
      if (!result.ok) {
        return { ok: false, code: result.code };
      }
      savedRx.current = rxJson;
    }
    if (canOrderTests) {
      const current = testsRef.current;
      const testsJson = testsKey(current);
      if (testsJson !== savedTests.current) {
        const result = await saveTestOrders(visit.id, chipIds(current));
        if (!result.ok) {
          return { ok: false, code: result.code };
        }
        savedTests.current = testsJson;
        // Take over the server's statuses without undoing what was typed while this ran.
        setTests((now) => mergeServer(now, result.data.orders));
      }
    }
    return { ok: true };
  }, [note, rows, visit.id, canOrderTests]);

  const autosave = useAutosave({
    enabled: editable,
    delayMs: settings.autosaveSeconds * 1000,
    revision,
    save: saveAll,
  });

  // A doctor who closes the tab with unsaved typing is warned.
  const mustWarn = editable && (autosave.unsaved || autosave.state.phase === 'saving');
  useEffect(() => {
    if (!mustWarn) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [mustWarn]);

  function changeNote(patch: Partial<NoteDraft>) {
    setNote((n) => ({ ...n, ...patch }));
    setRevision((r) => r + 1);
    setActionError(null);
  }

  function changeRows(next: RxDraft[]) {
    setRows(next);
    setRevision((r) => r + 1);
    setActionError(null);
  }

  /** Opens the writing page for one block of the note (Pen mode). Nothing typed so far is lost: this screen stays mounted. */
  function onWrite(column: InkColumn) {
    if (!editable) {
      return;
    }
    setInkError(null);
    setWriting({
      column,
      initial: inkRef.current[column]?.strokes ?? null,
      onSave: async (doc) => {
        const result = await saveInk(visit.id, column, { strokes: doc });
        if (!result.ok) {
          return copy.saveInkError;
        }
        setInk((prev) => {
          const next = { ...prev };
          if (result.data.ink) {
            next[column] = result.data.ink;
          } else {
            delete next[column];
          }
          return next;
        });
        return null;
      },
    });
  }

  async function onSaveInk(doc: InkDoc) {
    if (!writing || inkSaving) {
      return;
    }
    setInkSaving(true);
    setInkError(null);
    const problem = await writing.onSave(doc);
    setInkSaving(false);
    if (problem) {
      setInkError(problem);
      return;
    }
    // the writing page must be gone (and its Back listener with it) before its history entry is taken off
    flushSync(() => setWriting(null));
    window.history.back();
  }

  async function onConvertAgain(column: InkColumn) {
    const result = await convertInkAgain(visit.id, column);
    if (result.ok && result.data.ink) {
      const next = result.data.ink;
      setInk((prev) => ({ ...prev, [column]: next }));
    } else if (!result.ok) {
      setActionError(copy.saveInkError);
    }
  }

  // While a block says Converting, ask now and then how the conversion stands (status and text only, no strokes).
  const converting = Object.values(ink).some((v) => v?.status === 'PENDING');
  useEffect(() => {
    if (!converting || !editable) {
      return;
    }
    const timer = window.setInterval(async () => {
      const result = await loadInkStatus(visit.id);
      if (!result.ok) {
        return;
      }
      const before = inkRef.current;
      const updates = result.data.ink;
      setInk((prev) => {
        const next = { ...prev };
        for (const column of Object.keys(updates) as InkColumn[]) {
          const u = updates[column];
          const current = prev[column];
          if (
            u &&
            current &&
            (current.status !== u.status || current.convertedText !== u.convertedText)
          ) {
            next[column] = {
              ...current,
              status: u.status,
              convertedText: u.convertedText,
              updatedAt: u.updatedAt,
            };
          }
        }
        return next;
      });
      // the converted text fills an EMPTY box, or one still holding the text of the last conversion; typing is never overwritten
      setNote((n) => {
        let changed = false;
        const patch: Partial<NoteDraft> = {};
        for (const column of Object.keys(updates) as InkColumn[]) {
          const u = updates[column];
          const was = before[column];
          if (u && was?.status === 'PENDING' && u.status === 'DONE' && u.convertedText !== null) {
            const typed = n[column].trim();
            if (typed === '' || typed === (was.convertedText ?? '').trim()) {
              patch[column] = u.convertedText;
              changed = true;
            }
          }
        }
        if (!changed) {
          return n;
        }
        const merged = { ...n, ...patch };
        // the server already holds this text in the note column: it is not a change to save again
        savedNote.current = JSON.stringify(noteToBody(merged));
        return merged;
      });
    }, penConfig.pollMs);
    return () => window.clearInterval(timer);
  }, [converting, editable, visit.id]);

  function addTest(test: TestItem) {
    setTests((t) => addChip(t, test));
    setRevision((r) => r + 1);
    setActionError(null);
  }

  function removeTest(chargeItemId: string) {
    setTests((t) => removeChip(t, chargeItemId));
    setRevision((r) => r + 1);
    setActionError(null);
  }

  async function onStart() {
    if (startInFlight.current) {
      return;
    }
    startInFlight.current = true;
    setStarting(true);
    setActionError(null);
    const result = await startConsultation(visit.id);
    startInFlight.current = false;
    setStarting(false);
    if (!result.ok) {
      setActionError(opdErrorMessageFor(result.code));
      return;
    }
    setVisit(result.data.visit);
  }

  /** Checks the note, then asks the doctor to confirm: completing locks the note and the prescription. */
  function onComplete() {
    if (completeInFlight.current || !editable) {
      return;
    }
    setActionError(null);
    const penWritten = (['complaints', 'diagnosis'] as const).some(
      (c) => inkRef.current[c]?.source === 'PEN' && hasWriting(inkRef.current[c]?.strokes),
    );
    if (!canCompleteNote(note) && !penWritten) {
      setActionError(copy.needsText);
      return;
    }
    if (incomplete > 0) {
      setActionError(copy.incompleteRows);
      return;
    }
    setConfirming(true);
  }

  async function doComplete() {
    if (completeInFlight.current || !editable) {
      return;
    }
    setConfirming(false);
    completeInFlight.current = true;
    setCompleting(true);
    const saved = await autosave.flush();
    if (!saved) {
      completeInFlight.current = false;
      setCompleting(false);
      setActionError(copy.saveStatusError);
      return;
    }
    const result = await completeConsultation(visit.id);
    completeInFlight.current = false;
    setCompleting(false);
    if (!result.ok) {
      setActionError(opdErrorMessageFor(result.code));
      return;
    }
    setVisit(result.data.visit);
    setAddenda(result.data.addenda);
    setNoteView(result.data.consultation);
    setVersions(result.data.versions ?? []);
    setNote(noteFromView(result.data.consultation));
    setRows(rxFromView(result.data.prescription));
    setInk(result.data.ink ?? {});
  }

  const status = autosave.state;
  const saveLine = !editable
    ? null
    : status.phase === 'saving'
      ? copy.saveStatusSaving
      : status.phase === 'error'
        ? copy.saveStatusError
        : autosave.unsaved
          ? copy.saveStatusUnsaved
          : status.phase === 'saved' && status.savedAt
            ? fill(copy.saveStatusSaved, { time: formatClock(status.savedAt) })
            : copy.saveStatusIdle;

  const showClinical = visit.status === 'IN_CONSULTATION' || completed;

  // The writing page takes the place of the screen while it is open; the screen stays mounted (hidden), so nothing
  // typed or chosen is lost when the doctor goes back.
  let penPage: ReactNode = null;
  if (writing) {
    const blockLabel = {
      complaints: copy.complaints,
      diagnosis: copy.diagnosis,
      advice: copy.advice,
    }[writing.column];
    const receptionText = visit.receptionSymptoms
      ? fill(copy.receptionLine, {
          name: visit.receptionistName ?? '',
          text: visit.receptionSymptoms,
        })
      : null;
    const patientLine = factLine([
      visit.patient.name,
      whole(visit.patient.uhid),
      visit.token?.label,
      visit.patient.gender ? genderLabel(visit.patient.gender) : null,
      visit.patient.ageYears === null ? null : ageDisplay(visit.patient),
    ]);
    penPage = (
      <div className="consult-page content-container-inner">
        <PenWritingPage
          title={blockLabel}
          patientLine={patientLine}
          receptionLine={receptionText}
          initial={writing.initial}
          allowMouse={handwriting.allowMouse}
          convertOn={handwriting.conversionOn}
          saving={inkSaving}
          error={inkError}
          onSave={(doc) => void onSaveInk(doc)}
          onCancel={() => {
            setWriting(null);
            setInkError(null);
          }}
        />
      </div>
    );
  }

  return (
    <>
      {penPage}
      <div
        hidden={writing !== null}
        className="consult-page content-container-inner"
        onPointerDownCapture={() => {
          pointerDown.current = true;
        }}
        onPointerUp={(e) => {
          pointerDown.current = false;
          showWholeField(barRef.current, e.target);
        }}
        onPointerCancel={() => {
          pointerDown.current = false;
        }}
        onFocus={(e) => {
          if (!pointerDown.current) showWholeField(barRef.current, e.target);
        }}
      >
        <PageHeader title={copy.title} backHref={backHref} />
        <div className="consult-area-header">
          <VisitHeader visit={visit} />
        </div>

        {visit.status === 'WAITING' ? (
          <div className="consult-card flex flex-col gap-[var(--space-2)]">
            <p className="type-label text-muted-foreground">
              {canWrite ? copy.waitingNote : copy.notStartedReadOnly}
            </p>
            {canWrite ? (
              <div>
                <Button
                  type="button"
                  className="touch-target"
                  disabled={starting}
                  onClick={() => void onStart()}
                >
                  {starting ? copy.starting : copy.start}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {editable && !initial.doctorDetails.registrationNo ? (
          <p role="note" className="settings-reminder type-label">
            {staffCopy.doctorProfile.consultReminder}{' '}
            <Link href="/app/profile" className="underline">
              {staffCopy.doctorProfile.consultReminderLink}
            </Link>
          </p>
        ) : null}

        <div className="consult-grid">
          <section className="consult-card consult-area-vitals" aria-label={copy.vitalsHeading}>
            <VitalsSummary
              readings={vitals}
              editHref={canRecordVitals ? vitalsPath(visit.id) : undefined}
            />
          </section>

          {showClinical ? (
            <>
              <section
                className="consult-card consult-card-fill consult-area-note"
                aria-label={copy.notesHeading}
              >
                <div className="consult-note-head">
                  <div>
                    <h2 className="section-heading">{copy.notesHeading}</h2>
                    <p className="type-small text-muted-foreground">
                      {completed
                        ? canAmend
                          ? copy.completedEditNote
                          : copy.completedBanner
                        : copy.notesSavedHint}
                    </p>
                  </div>
                  {editable ? (
                    <div
                      role="group"
                      aria-label={copy.inputMethod}
                      className="consult-input-toggle"
                    >
                      <button
                        type="button"
                        className={mode === 'type' ? 'consult-toggle-on' : 'consult-toggle-off'}
                        aria-pressed={mode === 'type'}
                        onClick={() => setMode('type')}
                      >
                        {copy.inputType}
                      </button>
                      <button
                        type="button"
                        className={mode === 'pen' ? 'consult-toggle-on' : 'consult-toggle-off'}
                        aria-pressed={mode === 'pen'}
                        onClick={() => setMode('pen')}
                      >
                        {copy.inputPen}
                      </button>
                    </div>
                  ) : null}
                  {completed ? (
                    <div className="flex flex-wrap items-center gap-[var(--space-2)]">
                      <span className="note-locked-chip">{copy.completedLocked}</span>
                      <DirectPrintButton
                        path={printPaths.prescription(visit.id)}
                        label={staffCopy.print.prescription.print}
                        size="default"
                      />
                      <DirectPrintButton
                        path={printPaths.patientReport(visit.id)}
                        label={staffCopy.print.patientReport.print}
                        size="default"
                      />
                    </div>
                  ) : null}
                </div>
                {!canWrite && !completed ? (
                  <p className="type-label text-muted-foreground">{copy.readOnlyNote}</p>
                ) : null}
                <ConsultNoteFields
                  note={note}
                  onChange={changeNote}
                  readOnly={!editable}
                  mode={mode}
                  ink={ink}
                  onWrite={onWrite}
                  onConvertAgain={(column) => void onConvertAgain(column)}
                  receptionLine={
                    visit.receptionSymptoms
                      ? fill(copy.receptionLine, {
                          name: visit.receptionistName ?? '',
                          text: visit.receptionSymptoms,
                        })
                      : null
                  }
                  calendar={{
                    weekStart: settings.calendarWeekStart,
                    quickDays: settings.followUpQuickDays,
                    minDate: visit.visitDate,
                  }}
                />
              </section>

              <section
                className="consult-card consult-card-fill consult-area-rx"
                aria-label={staffCopy.opd.clinical.rx.heading}
              >
                <h2 className="section-heading">{staffCopy.opd.clinical.rx.heading}</h2>
                <PrescriptionEditor
                  rows={rows}
                  onChange={changeRows}
                  nextId={() => nextRowId.current++}
                  readOnly={!editable}
                  search={settings}
                  hideHeading
                  stockCheck={canCheckStock && editable}
                />
                {settings.testsSearch && (canOrderTests || tests.length > 0) ? (
                  <TestsBox
                    chips={tests}
                    onAdd={addTest}
                    onRemove={removeTest}
                    readOnly={!editable || !canOrderTests}
                    search={settings.testsSearch}
                  />
                ) : null}
                {editable && incomplete > 0 ? (
                  <p role="status" className="type-small text-destructive">
                    {fill(copy.incompleteRowsHint, { count: incomplete })}
                  </p>
                ) : null}
              </section>

              {completed ? (
                <section
                  className="consult-card consult-area-addenda"
                  aria-label={staffCopy.opd.clinical.addenda.heading}
                >
                  <h2 className="section-heading">{staffCopy.opd.clinical.addenda.heading}</h2>
                  <ConsultAddenda
                    visitId={visit.id}
                    addenda={addenda}
                    canAdd={false}
                    onChange={setAddenda}
                    hideHeading
                  />
                </section>
              ) : null}

              {completed && noteView ? (
                <section
                  className="consult-card consult-area-addenda"
                  aria-label={staffCopy.opd.clinical.amend.heading}
                >
                  <h2 className="section-heading">
                    {staffCopy.opd.clinical.amend.heading}
                    {noteView?.amended
                      ? ` · ${fill(staffCopy.opd.clinical.amend.amendedMark, { version: noteView.currentVersion ?? 0 })}`
                      : ''}
                  </h2>
                  <ConsultAmendPanel
                    visitId={visit.id}
                    key={noteView.currentVersion ?? 0}
                    note={noteView}
                    versions={versions}
                    canAmend={canAmend}
                    prescription={rxView}
                    search={settings}
                    ink={ink}
                    onWriteInk={(column, current, apply) => {
                      setInkError(null);
                      setWriting({
                        column,
                        initial: current,
                        onSave: async (doc) => {
                          apply(doc);
                          return null;
                        },
                      });
                    }}
                    onAmended={(result) => {
                      setNoteView(result.consultation);
                      setVersions(result.versions ?? []);
                      setNote(noteFromView(result.consultation));
                      setRows(rxFromView(result.prescription));
                      setRxView(result.prescription);
                      setInk(result.ink ?? {});
                    }}
                  />
                </section>
              ) : null}
            </>
          ) : null}

          <div ref={barRef} className="consult-area-actions consult-actions-block">
            {actionError ? <Alert tone="danger">{actionError}</Alert> : null}

            {editable ? (
              <div className="consult-actions">
                <Button
                  type="button"
                  variant="outline"
                  className="touch-target"
                  disabled={completing || status.phase === 'saving'}
                  onClick={() => void autosave.saveNow()}
                >
                  {copy.saveDraft}
                </Button>
                <Button
                  type="button"
                  className="touch-target"
                  disabled={completing}
                  onClick={onComplete}
                >
                  {completing ? copy.completing : copy.complete}
                </Button>
                <p role="status" className="type-small text-muted-foreground">
                  {saveLine}
                </p>
              </div>
            ) : null}
          </div>

          {confirming ? (
            <ConfirmDialog
              title={copy.completeConfirmTitle}
              confirmLabel={copy.completeConfirmAction}
              onCancel={() => setConfirming(false)}
              onConfirm={() => void doComplete()}
            >
              {copy.completeConfirmBody}
            </ConfirmDialog>
          ) : null}

          <div className="consult-area-footer consult-footer">
            <Link
              href={backHref}
              className={cn(
                buttonVariants({ variant: 'outline' }),
                'touch-target shrink-0 consult-footer-back',
              )}
            >
              {copy.backToQueue}
            </Link>
            <div className="consult-footer-previous">{children}</div>
          </div>
        </div>
      </div>
    </>
  );
}
