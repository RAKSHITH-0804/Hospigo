'use client';

import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { RefundRequestAction } from '@/components/opd/refund-request-action';
import { SymptomsLine } from '@/components/opd/symptoms-line';
import { DirectPrintButton } from '@/components/print/direct-print-button';
import { printPaths } from '@/lib/print/direct-print';
import { ageText } from '@/components/opd/visit-header';
import { ReportReviewButton } from '@/components/opd/report-review';
import { ReportNoticeChip } from '@/components/radiology/report-notices';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { SearchBox } from '@/components/ui/search-box';
import { StatCard } from '@/components/ui/stat-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { PageHeader } from '@/components/ui/page-header';
import { staffCopy } from '@/config/staff-copy';
import { consultPath, loadQueue, vitalsPath } from '@/lib/opd/clinical-client';
import { fill, formatClock } from '@/lib/opd/clinical-format';
import type { QueueItem, QueueResponse } from '@/lib/opd/clinical-types';
import { ABORTED_CODE } from '@/lib/patients/client';
import { EMPTY_VALUE, formatDateOnly, genderLabel } from '@/lib/patients/format';
import { cn } from '@/lib/utils';

const copy = staffCopy.opd.clinical.queue;
const reviewCopy = staffCopy.opd.reportReview;

/** A Report review visit: a patient back with a scan report (no token, no fee). */
const isReview = (item: QueueItem): boolean => item.visitType === 'REPORT_REVIEW';

type Filter = 'WAITING' | 'COMPLETED' | 'ALL';

function matches(item: QueueItem, filter: Filter): boolean {
  if (filter === 'ALL') {
    return true;
  }
  return filter === 'COMPLETED' ? item.status === 'COMPLETED' : item.status !== 'COMPLETED';
}

/**
 * The OPD list for a doctor (own patients), a nurse or reception (the whole branch, read only):
 * who is waiting now, who is in consultation and who was completed today, with the vitals state.
 * Staff who act (doctor, nurse) start on "Waiting"; read-only staff (reception) start on "All".
 * The first list comes from the server; this keeps it fresh every few seconds (a setting) and on
 * demand. A failed refresh keeps the list on screen and says so: the screen never goes blank.
 */
export function OpdQueue({
  initial,
  refreshSeconds,
  canOpenConsultation,
  canViewNotes,
  canRecordVitals,
  canRequestCancel = false,
  allBranches = false,
  canPrintClinical = false,
  canEditSymptoms = false,
  canRaiseReportReview = false,
}: {
  initial: QueueResponse;
  refreshSeconds: number;
  canOpenConsultation: boolean;
  canViewNotes: boolean;
  canRecordVitals: boolean;
  /** Reception may ask to cancel a waiting visit (opd.refunds.request). */
  canRequestCancel?: boolean;
  /** The combined view of every branch the person may read (Phase 2.2). */
  allBranches?: boolean;
  /** May print the prescription and the patient report of a completed visit (reception, nurse). */
  canPrintClinical?: boolean;
  /** Reception may change the symptoms of a waiting visit (opd.visits.create). */
  canEditSymptoms?: boolean;
  /** Reception and a nurse may start a Report review for a patient with a ready report (opd.reportreview.create). */
  canRaiseReportReview?: boolean;
}) {
  const [data, setData] = useState<QueueResponse>(initial);
  const [updatedAt, setUpdatedAt] = useState<Date>(() => new Date());
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>(
    canOpenConsultation || canRecordVitals ? 'WAITING' : 'ALL',
  );
  const [doctorId, setDoctorId] = useState('');
  const [query, setQuery] = useState('');
  const inFlight = useRef(false);
  const doctorRef = useRef('');

  const refresh = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setRefreshing(true);
    const result = await loadQueue(undefined, doctorRef.current || undefined, allBranches);
    inFlight.current = false;
    setRefreshing(false);
    if (result.ok) {
      setData(result.data);
      setUpdatedAt(new Date());
      setRefreshFailed(false);
    } else if (result.code !== ABORTED_CODE) {
      setRefreshFailed(true);
    }
  }, []);

  useEffect(() => {
    if (refreshSeconds <= 0) {
      return;
    }
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    }, refreshSeconds * 1000);
    return () => clearInterval(timer);
  }, [refreshSeconds, refresh]);

  function chooseDoctor(id: string) {
    doctorRef.current = id;
    setDoctorId(id);
    void refresh();
  }

  const waiting = data.items.filter((i) => i.status === 'WAITING').length;
  const inConsultation = data.items.filter((i) => i.status === 'IN_CONSULTATION').length;
  const completed = data.items.filter((i) => i.status === 'COMPLETED').length;
  const needle = query.trim().toLowerCase();
  const found = data.items.filter(
    (i) =>
      matches(i, filter) &&
      (needle === '' ||
        [i.patient.name, i.patient.uhid, i.token?.label ?? '', i.doctor.name].some((text) =>
          text.toLowerCase().includes(needle),
        )),
  );
  // the open report reviews sit in their own strip at the top; the finished ones stay in the list, tagged
  const reviewStrip =
    filter === 'COMPLETED' ? [] : found.filter((i) => isReview(i) && i.status !== 'COMPLETED');
  const shown = found.filter((i) => !(isReview(i) && i.status !== 'COMPLETED'));
  const showDoctor = data.scope === 'BRANCH';

  const columns: DataTableColumn<QueueItem>[] = [
    {
      id: 'token',
      header: copy.colToken,
      cell: (v) => (
        <div className="flex flex-col">
          <span className={v.token ? 'opd-token' : 'type-label-strong'}>
            {v.token?.label ?? EMPTY_VALUE}
          </span>
          {v.visitDate !== data.date && v.status !== 'COMPLETED' ? (
            <span className="type-small text-destructive">
              {fill(copy.fromEarlier, { date: formatDateOnly(v.visitDate) })}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'patient',
      header: copy.colPatient,
      cell: (v) => (
        <div className="flex flex-col">
          <span className="type-label-strong">
            {v.patient.name} <ReportNoticeChip visitId={v.id} />
            {isReview(v) ? <Badge variant="info">{reviewCopy.tag}</Badge> : null}
          </span>
          <span className="type-small text-muted-foreground">
            {v.patient.uhid} · {genderLabel(v.patient.gender)} · {ageText(v.patient.ageYears)}
            {v.branchName ? ` · ${v.branchName}` : ''}
          </span>
          <SymptomsLine
            key={`${v.id}-${v.receptionSymptoms ?? ''}`}
            visitId={v.id}
            initial={v.receptionSymptoms ?? null}
            editable={canEditSymptoms && v.status === 'WAITING'}
          />
        </div>
      ),
    },
    ...(showDoctor
      ? [{ id: 'doctor', header: copy.colDoctor, cell: (v: QueueItem) => v.doctor.name }]
      : []),
    {
      id: 'waiting',
      header: copy.colWaiting,
      cell: (v) =>
        v.status === 'WAITING' && v.queuedAt ? (
          <span suppressHydrationWarning>
            {fill(copy.waitMinutes, {
              n: Math.max(0, Math.round((Date.now() - new Date(v.queuedAt).getTime()) / 60_000)),
            })}
          </span>
        ) : (
          ''
        ),
    },
    {
      id: 'status',
      header: copy.colStatus,
      cell: (v) => (
        <div className="flex flex-col items-start gap-[var(--space-1)]">
          <StatusBadge kind="visit" value={v.status} />
          {v.status === 'COMPLETED' && v.completedAt ? (
            <span className="type-small text-muted-foreground">
              {fill(copy.completedAt, { time: formatClock(new Date(v.completedAt)) })}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'vitals',
      labelOnPhone: true,
      header: copy.colVitals,
      cell: (v) => {
        // A finished visit without vitals is not "pending" any more: nobody recorded them.
        const missed = v.status === 'COMPLETED' && !v.vitalsRecorded;
        return (
          <Badge variant={v.vitalsRecorded ? 'success' : missed ? 'warning' : 'neutral'}>
            {v.vitalsRecorded
              ? copy.vitalsDone
              : missed
                ? copy.vitalsNotRecorded
                : copy.vitalsPending}
          </Badge>
        );
      },
    },
    {
      id: 'actions',
      header: '',
      cell: (v) => {
        const done = v.status === 'COMPLETED';
        return (
          <div className="flex flex-wrap gap-[var(--space-2)]">
            {canOpenConsultation && !done ? (
              <Link
                href={consultPath(v.id)}
                className={cn(buttonVariants({ variant: 'default' }), 'touch-target')}
              >
                {copy.open}
              </Link>
            ) : null}
            {done && canViewNotes ? (
              <Link
                href={consultPath(v.id)}
                className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
              >
                {copy.view}
              </Link>
            ) : null}
            {canRecordVitals ? (
              <Link
                href={vitalsPath(v.id)}
                className={cn(
                  buttonVariants({
                    variant: canOpenConsultation || done ? 'outline' : 'default',
                  }),
                  'touch-target',
                )}
              >
                {done ? staffCopy.opd.clinical.vitals.viewVitals : copy.vitals}
              </Link>
            ) : null}
            {canPrintClinical && done ? (
              <>
                <DirectPrintButton
                  path={printPaths.prescription(v.id)}
                  label={staffCopy.opd.clinical.queue.printPrescription}
                  size="default"
                />
                <DirectPrintButton
                  path={printPaths.patientReport(v.id)}
                  label={staffCopy.opd.clinical.queue.printReport}
                  size="default"
                />
              </>
            ) : null}
            {canRequestCancel && v.status === 'WAITING' ? (
              <RefundRequestAction kind="CANCEL" visitId={v.id} onSent={() => void refresh()} />
            ) : null}
          </div>
        );
      },
    },
  ];

  const tabs: Array<{ id: Filter; label: string; count: number }> = [
    { id: 'WAITING', label: copy.tabWaiting, count: waiting + inConsultation },
    { id: 'COMPLETED', label: copy.tabCompleted, count: completed },
    { id: 'ALL', label: copy.tabAll, count: data.items.length },
  ];

  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        title={copy.title}
        description={data.scope === 'OWN' ? copy.descriptionOwn : copy.descriptionBranch}
        actions={
          <>
            {canRaiseReportReview ? <ReportReviewButton onRaised={() => void refresh()} /> : null}
            <Button
              type="button"
              variant="outline"
              className="touch-target"
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              <RefreshCw aria-hidden="true" className="size-[var(--size-icon-menu)]" />
              {refreshing ? copy.refreshing : copy.refresh}
            </Button>
          </>
        }
      />
      <div className="kit-card-grid opd-queue-stats">
        <StatCard label={copy.cardWaiting} value={waiting} hint={copy.cardHint} />
        <StatCard label={copy.cardWithDoctor} value={inConsultation} hint={copy.cardHint} />
        <StatCard label={copy.cardCompleted} value={completed} hint={copy.cardHintToday} />
      </div>
      <div className="kit-toolbar">
        <FilterTabs
          label={copy.filterLabel}
          value={filter}
          onChange={(value) => setFilter(value as Filter)}
          items={tabs.map((tab) => ({ value: tab.id, label: tab.label, count: tab.count }))}
        />
        <SearchBox
          label={copy.searchLabel}
          placeholder={copy.searchPlaceholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {data.scope === 'BRANCH' && (data.doctors.length > 0 || doctorId) ? (
          <SelectField
            label={copy.doctorFilter}
            hideLabel
            value={doctorId}
            narrow
            onChange={(event) => chooseDoctor(event.target.value)}
          >
            <option value="">{copy.allDoctors}</option>
            {data.doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SelectField>
        ) : null}
        <p className="type-small text-muted-foreground" role="status">
          {fill(copy.summary, { waiting, inConsultation, completed })} ·{' '}
          {fill(copy.updatedAt, { time: formatClock(updatedAt) })}
        </p>
      </div>
      {refreshFailed ? <Alert tone="danger">{copy.refreshFailed}</Alert> : null}
      {reviewStrip.length > 0 ? (
        <section
          className="flex flex-col gap-[var(--space-2)]"
          aria-label={reviewCopy.strip.heading}
        >
          <div className="flex flex-col">
            <h2 className="section-heading">{reviewCopy.strip.heading}</h2>
            <p className="type-small text-muted-foreground">{reviewCopy.strip.description}</p>
          </div>
          <DataTable
            columns={columns}
            rows={reviewStrip}
            ariaLabel={reviewCopy.strip.heading}
            stackOnPhone
          />
        </section>
      ) : null}
      {shown.length === 0 && reviewStrip.length > 0 ? null : shown.length === 0 ? (
        filter === 'COMPLETED' ? (
          <EmptyState
            title={copy.emptyCompletedTitle}
            description={copy.emptyCompletedDescription}
          />
        ) : (
          <EmptyState title={copy.emptyTitle} description={copy.emptyDescription} />
        )
      ) : (
        <DataTable
          columns={columns}
          rows={shown}
          ariaLabel={copy.title}
          stacksBelow="medium"
          stackOnPhone
        />
      )}
    </div>
  );
}
