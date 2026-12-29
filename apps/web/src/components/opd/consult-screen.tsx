'use client';

import { ArrowLeft, Check } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { CardHeading } from '@/components/settings/page-title';
import { ConsultAddenda } from '@/components/opd/consult-addenda';
import { ConsultAmendPanel } from '@/components/opd/consult-amend-panel';
import { ConsultNoteFields, type NoteMode } from '@/components/opd/consult-note-fields';
import {
  PrescriptionEditor,
  type MedicineSearchSettings,
} from '@/components/opd/prescription-editor';
import { TestsBox, type TestsSearchSettings } from '@/components/opd/tests-box';
import { ConsultHeader } from '@/components/opd/consult-header';
import { ConsultVisitDetails } from '@/components/opd/consult-visit-details';
import { CLINICAL_STATUS_VARIANT } from '@/components/opd/visit-header';
import { VitalsSummary } from '@/components/opd/vitals-summary';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { factLine, whole } from '@/components/ui/facts';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { Segmented } from '@/components/ui/segmented';
import { Tabs } from '@/components/ui/tabs';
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
const TAB_ID = 'consult';

type ConsultView = 'consult' | 'history' | 'radiology';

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
  canReadVitals = true,
  canViewPatient = false,
  context,
  scans,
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
  /** The vitals were read for this person (otherwise the rail says nothing about them). */
  canReadVitals?: boolean;
  /** The person may open the patient record from the header card. */
  canViewPatient?: boolean;
  /** The server-rendered report review section (a Report review visit only). */
  context?: ReactNode;
  /** The server-rendered scan reports of this visit (those who may read them). */
  scans?: ReactNode;
  /** The server-rendered "previous visits" section. */
  children?: ReactNode;
}) {
  const [visit, setVisit] = useState<ClinicalVisit>(initial.visit);
  const [view, setView] = useState<ConsultView>('consult');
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
          header={<ConsultHeader visit={visit} canViewPatient={canViewPatient} />}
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

  const receptionLine = visit.receptionSymptoms
    ? fill(copy.receptionLine, {
        name: visit.receptionistName ?? '',
        text: visit.receptionSymptoms,
      })
    : null;
  const noteProps = {
    note,
    onChange: changeNote,
    readOnly: !editable,
    mode,
    ink,
    onWrite,
    onConvertAgain: (column: InkColumn) => void onConvertAgain(column),
    calendar: {
      weekStart: settings.calendarWeekStart,
      quickDays: settings.followUpQuickDays,
      minDate: visit.visitDate,
    },
  };
  // the Tests box has a tab of its own too: the same panel, shown wide
  const showTests = showClinical && !!settings.testsSearch && (canOrderTests || tests.length > 0);
  const tabs = [
    { value: 'consult', label: copy.tabConsultation },
    { value: 'history', label: copy.tabHistory },
    ...(showTests ? [{ value: 'tests', label: copy.tabTests }] : []),
    ...(scans ? [{ value: 'radiology', label: copy.tabRadiology }] : []),
  ];
  const backLink = (className: string) => (
    <Link
      href={backHref}
      className={cn(buttonVariants({ variant: 'outline' }), 'touch-target shrink-0', className)}
    >
      <ArrowLeft aria-hidden="true" />
      {copy.backToQueue}
    </Link>
  );

  return (
    <>
      {penPage}
      <div
        hidden={writing !== null}
        className="consult-page content-container-inner"
        data-view={view}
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
        <PageHeader
          title={copy.title}
          actions={
            <>
              {backLink('no-print')}
              <Badge variant={CLINICAL_STATUS_VARIANT[visit.status]}>
                {staffCopy.opd.clinical.visitStatus[visit.status]}
              </Badge>
            </>
          }
        />
        <ConsultHeader visit={visit} canViewPatient={canViewPatient} />

        {editable && !initial.doctorDetails.registrationNo ? (
          <p role="note" className="settings-reminder type-label">
            {staffCopy.doctorProfile.consultReminder}{' '}
            <Link href="/app/profile" className="underline">
              {staffCopy.doctorProfile.consultReminderLink}
            </Link>
          </p>
        ) : null}

        <Tabs
          items={tabs}
          value={view}
          onChange={(value) => setView(value as ConsultView)}
          idBase={TAB_ID}
          className="consult-tabs"
        />

        <div
          role="tabpanel"
          id={`${TAB_ID}-panel-${view}`}
          aria-labelledby={`${TAB_ID}-tab-${view}`}
          className="consult-body"
        >
          {context ? <div className="consult-context">{context}</div> : null}

          <div className="ui-workspace-wrap">
            <div
              className="ui-workspace consult-grid"
              data-layout={showClinical ? 'consult' : 'start'}
            >
              <div className="consult-col consult-col-rail">
                <ConsultVisitDetails
                  visit={visit}
                  vitalsRecorded={canReadVitals ? vitals.length > 0 : undefined}
                />
                <div className="consult-history">
                  {children}
                  <button
                    type="button"
                    className="ui-panel-link touch-target consult-history-link"
                    onClick={() => setView('history')}
                  >
                    {copy.historyLink}
                  </button>
                </div>
              </div>

              <div className="consult-col consult-col-main">
                {visit.status === 'WAITING' ? (
                  <Panel className="consult-panel" label={copy.start}>
                    <div className="consult-start">
                      <p className="type-label text-muted-foreground">
                        {canWrite ? copy.waitingNote : copy.notStartedReadOnly}
                      </p>
                      {canWrite ? (
                        <Button
                          type="button"
                          className="touch-target"
                          disabled={starting}
                          onClick={() => void onStart()}
                        >
                          {starting ? copy.starting : copy.start}
                        </Button>
                      ) : null}
                    </div>
                  </Panel>
                ) : null}

                <section
                  className="ui-panel consult-panel consult-area-vitals"
                  aria-label={copy.vitalsHeading}
                >
                  <VitalsSummary
                    readings={vitals}
                    editHref={canRecordVitals ? vitalsPath(visit.id) : undefined}
                    viewHref={canReadVitals ? vitalsPath(visit.id) : undefined}
                  />
                </section>

                {showClinical ? (
                  <section
                    className="ui-panel consult-panel consult-area-note"
                    aria-label={copy.notesHeading}
                  >
                    <div className="ui-panel-head">
                      <div className="min-w-0">
                        <CardHeading className="ui-panel-title">{copy.notesHeading}</CardHeading>
                        {completed || editable ? (
                          <p className="type-small text-muted-foreground">
                            {completed
                              ? canAmend
                                ? copy.completedEditNote
                                : copy.completedBanner
                              : copy.notesSavedHint}
                          </p>
                        ) : null}
                      </div>
                      {editable ? (
                        <div className="consult-input-toggle">
                          <Segmented
                            label={copy.inputMethod}
                            options={[
                              { value: 'type', label: copy.inputType },
                              { value: 'pen', label: copy.inputPen },
                            ]}
                            value={mode}
                            onChange={(value) => setMode(value as NoteMode)}
                          />
                        </div>
                      ) : completed ? (
                        <span className="note-locked-chip">{copy.completedLocked}</span>
                      ) : (
                        <Badge variant="neutral">{copy.readOnlyBadge}</Badge>
                      )}
                    </div>
                    {!canWrite && !completed ? (
                      <p className="type-label text-muted-foreground">{copy.readOnlyNote}</p>
                    ) : null}
                    <ConsultNoteFields
                      part="findings"
                      {...noteProps}
                      receptionLine={receptionLine}
                    />
                  </section>
                ) : null}
              </div>

              <div className="consult-col consult-col-side">
                {showClinical ? (
                  <>
                    <section
                      className="ui-panel consult-panel consult-area-rx"
                      aria-label={staffCopy.opd.clinical.rx.heading}
                    >
                      <PrescriptionEditor
                        rows={rows}
                        onChange={changeRows}
                        nextId={() => nextRowId.current++}
                        readOnly={!editable}
                        search={settings}
                        panelHead
                        stockCheck={canCheckStock && editable}
                      />
                      {editable && incomplete > 0 ? (
                        <p role="status" className="type-small text-destructive">
                          {fill(copy.incompleteRowsHint, { count: incomplete })}
                        </p>
                      ) : null}
                    </section>

                    {showTests && settings.testsSearch ? (
                      <div className="ui-panel consult-panel consult-tests">
                        <TestsBox
                          chips={tests}
                          onAdd={addTest}
                          onRemove={removeTest}
                          readOnly={!editable || !canOrderTests}
                          search={settings.testsSearch}
                        />
                      </div>
                    ) : null}
                  </>
                ) : null}

                {scans ? <div className="consult-scans">{scans}</div> : null}

                {showClinical ? (
                  <Panel title={copy.adviceHeading} className="consult-panel consult-area-advice">
                    <ConsultNoteFields part="advice" {...noteProps} />
                  </Panel>
                ) : null}
              </div>
            </div>
          </div>

          {completed ? (
            <section
              className="ui-panel consult-panel consult-area-addenda"
              aria-label={staffCopy.opd.clinical.addenda.heading}
            >
              <CardHeading className="ui-panel-title">
                {staffCopy.opd.clinical.addenda.heading}
              </CardHeading>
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
              className="ui-panel consult-panel consult-area-addenda"
              aria-label={staffCopy.opd.clinical.amend.heading}
            >
              <CardHeading className="ui-panel-title">
                {`${staffCopy.opd.clinical.amend.heading}${
                  noteView?.amended
                    ? ` · ${fill(staffCopy.opd.clinical.amend.amendedMark, { version: noteView.currentVersion ?? 0 })}`
                    : ''
                }`}
              </CardHeading>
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

        <div
          ref={barRef}
          className="ui-footer-bar ui-footer-bar-sticky consult-area-actions no-print"
          data-editable={editable || undefined}
        >
          {actionError ? (
            <div className="consult-footer-alert">
              <Alert tone="danger">{actionError}</Alert>
            </div>
          ) : null}
          <div className="ui-footer-note">
            {editable ? (
              <>
                {autosave.unsaved || status.phase === 'error' ? null : <Check aria-hidden="true" />}
                <p role="status">{saveLine}</p>
              </>
            ) : completed ? (
              <p>{copy.lockedNote}</p>
            ) : !canWrite ? (
              <p>{copy.footerReadOnly}</p>
            ) : null}
          </div>
          <div className="ui-footer-actions">
            {backLink('consult-footer-back')}
            {editable ? (
              <>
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
                  variant="success"
                  className="touch-target"
                  disabled={completing}
                  onClick={onComplete}
                >
                  <Check aria-hidden="true" />
                  {completing ? copy.completing : copy.complete}
                </Button>
              </>
            ) : null}
            {completed ? (
              <>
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
              </>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}
