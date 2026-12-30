'use client';

import Link from 'next/link';
import { CalendarDays, Check, Clock, HeartPulse, Plus, RefreshCw, Stethoscope } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { RefundRequestAction } from '@/components/opd/refund-request-action';
import { ReceptionSymptomsEditor } from '@/components/opd/reception-symptoms-editor';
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
import { Panel } from '@/components/ui/panel';
import { PersonAvatar } from '@/components/ui/person-avatar';
import { QueuePanel } from '@/components/ui/queue-panel';
import { SearchBox } from '@/components/ui/search-box';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { StatusBadge } from '@/components/ui/status-badge';
import { TableFooter } from '@/components/ui/table-footer';
import { TokenChip } from '@/components/ui/token-chip';
import { TwoLine } from '@/components/ui/two-line';
import { Workspace } from '@/components/ui/workspace';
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

/** The clock time the patient joined the queue (empty text when the visit has none). */
function queuedClock(item: QueueItem): string {
  return item.queuedAt ? formatClock(new Date(item.queuedAt)) : '';
}

/** A link that looks and measures like a row button (the one filled button is in the page header). */
function RowLink({
  href,
  label,
  children,
}: {
  href: string;
  /** The full name when the button shows fewer words. */
  label?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      data-slot="button"
      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'touch-target')}
    >
      {children}
    </Link>
  );
}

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
  canCreateVisit = false,
  branchToggle,
  notices,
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
  /** Shows "New visit": it starts from the patient list (opd.visits.create, billing and the registry). */
  canCreateVisit?: boolean;
  /** "All my branches", for a person with more than one branch. */
  branchToggle?: ReactNode;
  /** Messages of the page (a doctor's inpatient reports), under the header. */
  notices?: ReactNode;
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
  const [editingId, setEditingId] = useState<string | null>(null);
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

  const vitalsPending = data.items.filter(
    (i) => !i.vitalsRecorded && i.status !== 'COMPLETED',
  ).length;
  const today = data.items.filter((i) => i.visitDate === data.date).length;
  // the side panel shows the queue itself: the tabs and the search box do not change it
  const beingSeen = data.items.filter((i) => i.status === 'IN_CONSULTATION');
  const waitingNow = data.items.filter((i) => i.status === 'WAITING');

  const columns: DataTableColumn<QueueItem>[] = [
    {
      id: 'token',
      header: copy.colToken,
      cell: (v) => (
        <div className="opd-token-cell">
          {v.token ? (
            <TokenChip>{v.token.label}</TokenChip>
          ) : (
            <span className="type-label-strong">{EMPTY_VALUE}</span>
          )}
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
        <div className="ui-person opd-person">
          <PersonAvatar id={v.patient.id} name={v.patient.name} />
          <div className="ui-two-line">
            <div className="opd-person-name">
              <strong>{v.patient.name}</strong> <ReportNoticeChip visitId={v.id} />
              {isReview(v) ? <Badge variant="info">{reviewCopy.tag}</Badge> : null}
            </div>
            <small>
              {v.patient.uhid} · {genderLabel(v.patient.gender)} · {ageText(v.patient.ageYears)}
              {v.branchName ? ` · ${v.branchName}` : ''}
            </small>
            <SymptomsLine
              key={`${v.id}-${v.receptionSymptoms ?? ''}`}
              visitId={v.id}
              initial={v.receptionSymptoms ?? null}
              editable={canEditSymptoms && v.status === 'WAITING' && editingId !== v.id}
              onEdit={() => setEditingId(v.id)}
            />
          </div>
        </div>
      ),
    },
    ...(showDoctor
      ? [
          {
            id: 'doctor',
            header: copy.colDoctor,
            cell: (v: QueueItem) => <TwoLine primary={v.doctor.name} />,
          },
        ]
      : []),
    {
      id: 'time',
      header: copy.colTime,
      cell: (v) => (
        <div className="ui-two-line" suppressHydrationWarning>
          <span suppressHydrationWarning>{queuedClock(v) || EMPTY_VALUE}</span>
          {v.status === 'WAITING' && v.queuedAt ? (
            <small suppressHydrationWarning>
              {fill(copy.waitMinutes, {
                n: Math.max(0, Math.round((Date.now() - new Date(v.queuedAt).getTime()) / 60_000)),
              })}
            </small>
          ) : null}
          {v.status === 'COMPLETED' && v.completedAt ? (
            <small suppressHydrationWarning>
              {fill(copy.completedAt, { time: formatClock(new Date(v.completedAt)) })}
            </small>
          ) : null}
        </div>
      ),
    },
    {
      id: 'status',
      header: copy.colStatusVitals,
      cell: (v) => {
        // A finished visit without vitals is not "pending" any more: nobody recorded them.
        const missed = v.status === 'COMPLETED' && !v.vitalsRecorded;
        return (
          <div className="opd-status-cell">
            <StatusBadge kind="visit" value={v.status} />
            <small className={missed ? 'opd-vitals-missed' : undefined}>
              {copy.colVitals}:{' '}
              <span>
                {v.vitalsRecorded
                  ? copy.vitalsDone
                  : missed
                    ? copy.vitalsNotRecorded
                    : copy.vitalsPending}
              </span>
            </small>
          </div>
        );
      },
    },
    {
      id: 'actions',
      header: copy.colActions,
      cell: (v) => {
        const done = v.status === 'COMPLETED';
        const cancellable = canRequestCancel && v.status === 'WAITING';
        const none = done
          ? !canViewNotes && !canRecordVitals && !canPrintClinical
          : !canOpenConsultation && !canRecordVitals && !cancellable;
        // an empty cell stays empty, so a stacked row shows no heading for nothing
        return none ? null : (
          <div className="opd-row-actions">
            {canOpenConsultation && !done ? (
              <RowLink href={consultPath(v.id)}>{copy.open}</RowLink>
            ) : null}
            {done && canViewNotes ? <RowLink href={consultPath(v.id)}>{copy.view}</RowLink> : null}
            {canRecordVitals ? (
              <RowLink
                href={vitalsPath(v.id)}
                label={done ? staffCopy.opd.clinical.vitals.viewVitals : undefined}
              >
                {copy.vitals}
              </RowLink>
            ) : null}
            {canPrintClinical && done ? (
              <>
                <DirectPrintButton
                  path={printPaths.prescription(v.id)}
                  label={copy.printPrescription}
                  shortLabel={copy.printPrescriptionRow}
                />
                <DirectPrintButton
                  path={printPaths.patientReport(v.id)}
                  label={copy.printReport}
                  shortLabel={copy.printReportShort}
                />
              </>
            ) : null}
            {cancellable ? (
              <RefundRequestAction kind="CANCEL" visitId={v.id} onSent={() => void refresh()} />
            ) : null}
          </div>
        );
      },
    },
  ];

  const symptomsEditor = (v: QueueItem) =>
    editingId === v.id ? (
      <ReceptionSymptomsEditor
        visitId={v.id}
        initial={v.receptionSymptoms ?? null}
        onSaved={(text) => {
          setData((current) => ({
            ...current,
            items: current.items.map((i) =>
              i.id === v.id ? { ...i, receptionSymptoms: text } : i,
            ),
          }));
          setEditingId(null);
        }}
        onCancel={() => setEditingId(null)}
      />
    ) : null;

  const tabs: Array<{ id: Filter; label: string; count: number }> = [
    { id: 'WAITING', label: copy.tabWaiting, count: waiting + inConsultation },
    { id: 'COMPLETED', label: copy.tabCompleted, count: completed },
    { id: 'ALL', label: copy.tabAll, count: data.items.length },
  ];

  return (
    <div className="section-stack content-container-inner opd-queue">
      <PageHeader
        title={copy.title}
        description={data.scope === 'OWN' ? copy.descriptionOwn : copy.descriptionBranch}
        actions={
          <>
            {branchToggle}
            {canCreateVisit ? (
              <Link href="/app/patients" className={cn(buttonVariants(), 'touch-target')}>
                <Plus aria-hidden="true" className="size-[var(--size-icon-menu)]" />
                {staffCopy.opd.newVisit.action}
              </Link>
            ) : null}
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
      {notices}
      <StatRow label={copy.cardsLabel}>
        <StatCard label={copy.cardVisits} value={today} icon={<CalendarDays />} />
        <StatCard label={copy.cardWaiting} value={waiting} icon={<Clock />} tone="amber" />
        <StatCard label={copy.cardWithDoctor} value={inConsultation} icon={<Stethoscope />} />
        <StatCard
          label={copy.cardVitalsPending}
          value={vitalsPending}
          icon={<HeartPulse />}
          tone="amber"
        />
        <StatCard label={copy.cardCompleted} value={completed} icon={<Check />} tone="green" />
      </StatRow>
      {refreshFailed ? <Alert tone="danger">{copy.refreshFailed}</Alert> : null}
      <Workspace layout="queue">
        <div className="opd-queue-main">
          {reviewStrip.length > 0 ? (
            <Panel title={reviewCopy.strip.heading} hint={reviewCopy.strip.description} table>
              <DataTable
                columns={columns}
                rows={reviewStrip}
                ariaLabel={reviewCopy.strip.heading}
                stacksBelow="snug"
                stackOnPhone
                rowDetail={symptomsEditor}
              />
            </Panel>
          ) : null}
          <Panel table>
            <FilterTabs
              label={copy.filterLabel}
              value={filter}
              onChange={(value) => setFilter(value as Filter)}
              items={tabs.map((tab) => ({ value: tab.id, label: tab.label, count: tab.count }))}
            />
            <div className="opd-queue-tools">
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
              <SearchBox
                label={copy.searchLabel}
                placeholder={copy.searchPlaceholder}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            {shown.length > 0 ? (
              <DataTable
                columns={columns}
                rows={shown}
                ariaLabel={copy.title}
                stacksBelow="snug"
                stackOnPhone
                rowDetail={symptomsEditor}
              />
            ) : reviewStrip.length > 0 ? null : filter === 'COMPLETED' ? (
              <EmptyState
                title={copy.emptyCompletedTitle}
                description={copy.emptyCompletedDescription}
                compact
              />
            ) : (
              <EmptyState title={copy.emptyTitle} description={copy.emptyDescription} compact />
            )}
            <TableFooter
              summary={fill(copy.showing, { shown: found.length, total: data.items.length })}
            >
              <p role="status" suppressHydrationWarning>
                {fill(copy.summary, { waiting, inConsultation, completed })} ·{' '}
                {fill(copy.updatedAt, { time: formatClock(updatedAt) })}
              </p>
            </TableFooter>
          </Panel>
        </div>
        <QueuePanel
          title={copy.currentHeading}
          current={beingSeen.map((v) => ({
            key: v.id,
            status: { label: copy.statusInConsultation, variant: 'info' as const },
            token: v.token?.label,
            name: v.patient.name,
            detail: showDoctor ? v.doctor.name : undefined,
          }))}
          emptyCurrent={<EmptyState title={copy.currentNone} compact />}
          waitingTitle={fill(copy.waitingCount, { count: waitingNow.length })}
          rows={waitingNow.map((v) => ({
            key: v.id,
            token: v.token?.label ?? EMPTY_VALUE,
            name: v.patient.name,
            time: queuedClock(v),
          }))}
          footer={
            <Button
              type="button"
              variant="outline"
              className="touch-target"
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              <RefreshCw aria-hidden="true" className="size-[var(--size-icon-menu)]" />
              {copy.refreshQueue}
            </Button>
          }
        />
      </Workspace>
    </div>
  );
}
