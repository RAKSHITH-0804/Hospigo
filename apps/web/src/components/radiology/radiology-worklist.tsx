'use client';

import { RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { ErrorState } from '@/components/states/error-state';
import { ListTools } from './list-tools';
import { useTabCounts } from './use-tab-counts';
import { ReportPanel, type ReportRights } from './report-panel';
import { ScanStrip } from './scan-strip';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { FormActions } from '@/components/ui/form-blocks';
import { Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page-header';
import { Segmented } from '@/components/ui/segmented';
import { Pagination } from '@/components/ui/pagination';
import { Panel } from '@/components/ui/panel';
import { TwoLine } from '@/components/ui/two-line';
import { DetailsList } from '@/components/ui/workspace';
import { staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { bedName } from '@/lib/ipd/beds';
import { ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';
import {
  completeStudy,
  listConsumables,
  listStudies,
  loadStudy,
  recordConsent,
  startStudy,
} from '@/lib/radiology/client';
import { radiologyErrorMessage } from '@/lib/radiology/errors';
import type {
  ConsumableRow,
  StudiesResponse,
  StudyDetail,
  StudyRow,
  StudyUsageLine,
} from '@/lib/radiology/types';

const copy = staffCopy.radiology.work;
const status = staffCopy.radiology.studyStatus;
const kinds = staffCopy.radiology.modalities;
const paging = staffCopy.pagination;

/** The steps still to do, and the ones already done (the API takes a comma list of steps). */
const NO_REPORT_RIGHTS: ReportRights = {
  read: false,
  upload: false,
  version: false,
  type: false,
  share: false,
};

const TABS = { todo: 'BILLED,IN_PROGRESS', done: 'DONE,REPORTED' } as const;
type Tab = keyof typeof TABS;

const STATUS_VARIANT = {
  BILLED: 'neutral',
  IN_PROGRESS: 'info',
  DONE: 'success',
  REPORTED: 'success',
  NOT_DONE: 'warning',
} as const;

/** Where an inpatient is, or that they still wait for a bed. */
function whereLine(s: StudyRow): string {
  if (!s.inpatient) return '';
  const { bed, ipNumber } = s.inpatient;
  return bed
    ? fill(copy.atBed, { bed: bedName(bed.wardName, bed.bedNo, bed.bedsInWard), ip: ipNumber })
    : fill(copy.waitingBed, { ip: ipNumber });
}

type Line = { key: number; consumableId: string; quantity: string };

/**
 * Radiology, Scan work list: the paid scans, oldest first, in two tabs (to do, done). A technician opens a scan, records
 * the patient's consent when contrast is used, starts it and marks it done with the contrast and film used. Everyone with
 * the work list sees it; only the technician code changes anything. The API checks every step again.
 */
export function RadiologyWorklist({
  initial,
  initialErrorCode,
  otherTotal,
  canPerform,
  report = NO_REPORT_RIGHTS,
}: {
  initial: StudiesResponse | null;
  initialErrorCode: string | null;
  /** The number of scans on the tab that is not open first; the tabs show counts only with it. */
  otherTotal?: number;
  canPerform: boolean;
  /** What the person may do with the report of a finished scan (Open, Print copy, upload, type, send); none by default. */
  report?: ReportRights;
}) {
  const [data, setData] = useState(initial);
  const [tab, setTab] = useState<Tab>('todo');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    initial ? null : initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError,
  );
  const [tick, setTick] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const first = useRef(true);
  const counts = useTabCounts(TABS, tab, tick, initial?.total, otherTotal, q ? null : data);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let live = true;
    const timer = setTimeout(
      () => {
        setLoading(true);
        setError(null);
        void listStudies({ status: TABS[tab], q: q.trim(), page, sort }).then((result) => {
          if (!live) {
            return;
          }
          setLoading(false);
          if (result.ok) {
            setData(result.data);
          } else {
            setError(errorMessageFor(result.code));
          }
        });
      },
      q ? staffScreenConfig.searchDebounceMs : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [tab, q, page, sort, tick]);

  if (!data) {
    return <ErrorState message={error ?? copy.loadError} onRetry={() => setTick((n) => n + 1)} />;
  }
  const totalPages = Math.max(Math.ceil(data.total / data.pageSize), 1);
  const opened = data.items.find((s) => s.id === openId) ?? null;

  const columns: DataTableColumn<StudyRow>[] = [
    {
      id: 'patient',
      header: copy.columns.patient,
      cell: (s) => (
        <div className="flex flex-col">
          <TwoLine primary={s.patient.name} secondary={s.patient.uhid} />
          {s.inpatient ? <span className="type-small">{whereLine(s)}</span> : null}
        </div>
      ),
    },
    {
      id: 'scan',
      header: copy.columns.scan,
      cell: (s) => (
        <div className="flex flex-col">
          <span className="type-label inline-flex flex-wrap items-center gap-[var(--space-1)]">
            {s.name}
            {s.emergency ? (
              <Badge variant="danger">{staffCopy.investigations.scanOrder.emergency}</Badge>
            ) : null}
          </span>
          <span className="type-small text-muted-foreground">
            {s.modality ? (kinds[s.modality] ?? s.modality) : ''}
            {s.contrastPossible ? ` · ${copy.contrastBadge}` : ''}
          </span>
        </div>
      ),
    },
    {
      id: 'status',
      header: copy.columns.status,
      cell: (s) => <Badge variant={STATUS_VARIANT[s.status]}>{status[s.status] ?? s.status}</Badge>,
    },
    {
      id: tab === 'todo' ? 'billed' : 'done',
      header: tab === 'todo' ? copy.columns.billed : copy.columns.done,
      hideOnPhone: true,
      nowrap: true,
      cell: (s) => formatDateAndTime(tab === 'todo' ? s.createdAt : s.doneAt),
    },
    {
      id: 'actions',
      header: copy.columns.actions,
      cell: (s) => (
        <Button
          type="button"
          size="sm"
          variant={tab === 'todo' && canPerform ? 'default' : 'outline'}
          aria-label={fill(copy.openLabel, { name: s.patient.name })}
          onClick={() => setOpenId(s.id)}
        >
          {copy.open}
        </Button>
      ),
    },
  ];

  function changed(row: StudyRow) {
    setData((cur) =>
      cur ? { ...cur, items: cur.items.map((s) => (s.id === row.id ? row : s)) } : cur,
    );
  }

  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <Button
            type="button"
            variant="outline"
            className="touch-target"
            disabled={loading}
            onClick={() => setTick((n) => n + 1)}
          >
            <RefreshCw aria-hidden="true" className="size-[var(--size-icon-menu)]" />
            {loading ? copy.refreshing : copy.refresh}
          </Button>
        }
      />
      {flash ? (
        <p role="status" className="type-label text-foreground">
          {flash}
        </p>
      ) : null}
      {error ? (
        <Alert tone="danger">
          {error}{' '}
          <Button type="button" variant="outline" size="sm" onClick={() => setTick((n) => n + 1)}>
            {copy.retry}
          </Button>
        </Alert>
      ) : null}
      <Panel table label={copy.title} className="rad-list">
        <FilterTabs
          label={copy.tabsLabel}
          items={[
            { value: 'todo', label: copy.tabs.todo, count: counts.todo },
            { value: 'done', label: copy.tabs.done, count: counts.done },
          ]}
          value={tab}
          onChange={(value) => {
            setTab(value as Tab);
            setPage(1);
          }}
        />
        <ListTools
          searchLabel={copy.searchLabel}
          searchPlaceholder={copy.searchPlaceholder}
          query={q}
          onQuery={(value) => {
            setQ(value);
            setPage(1);
          }}
          sortLabel={copy.sortDateLabel}
          newestLabel={copy.sortNewest}
          oldestLabel={copy.sortOldest}
          sort={sort}
          onSort={(value) => {
            setSort(value);
            setPage(1);
          }}
        />
        {data.items.length === 0 ? (
          <EmptyState title={q ? copy.empty : tab === 'todo' ? copy.emptyTodo : copy.empty} />
        ) : (
          <div aria-busy={loading || undefined}>
            <DataTable<StudyRow>
              ariaLabel={copy.title}
              columns={columns}
              rows={data.items}
              stackOnPhone
            />
          </div>
        )}
        <Pagination
          className="rad-pager"
          page={data.page}
          totalPages={totalPages}
          total={data.total}
          previousLabel={paging.previous}
          nextLabel={paging.next}
          pageOfLabel={paging.pageOf}
          totalLabel={paging.total}
          onPrevious={() => setPage((p) => Math.max(p - 1, 1))}
          onNext={() => setPage((p) => Math.min(p + 1, totalPages))}
        />
      </Panel>
      {opened ? (
        <ScanDialog
          key={opened.id}
          row={opened}
          canPerform={canPerform}
          report={report}
          onClose={() => setOpenId(null)}
          onChanged={changed}
          onFinished={(message) => {
            setOpenId(null);
            setFlash(message);
            setTick((n) => n + 1);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * One scan: contrast question and consent, start, and done with the contrast and film used. Each button is one call; a
 * refusal shows its plain sentence and nothing else changes. The consumables are loaded when the dialog opens.
 */
function ScanDialog({
  row,
  canPerform,
  report,
  onClose,
  onChanged,
  onFinished,
}: {
  row: StudyRow;
  canPerform: boolean;
  report: ReportRights;
  onClose: () => void;
  onChanged: (row: StudyRow) => void;
  onFinished: (message: string) => void;
}) {
  const [study, setStudy] = useState<StudyDetail | StudyRow>(row);
  const [contrast, setContrast] = useState<'yes' | 'no'>(row.contrastUsed ? 'yes' : 'no');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [items, setItems] = useState<ConsumableRow[] | null>(null);
  const [itemsFailed, setItemsFailed] = useState(false);
  const [busy, setBusy] = useState<null | 'consent' | 'start' | 'complete'>(null);
  const [error, setError] = useState<string | null>(null);
  const keyRef = useRef(1);
  const inFlight = useRef(false);

  const [reason, setReason] = useState('');
  const [reasonOpen, setReasonOpen] = useState(false);
  const working = canPerform && (study.status === 'BILLED' || study.status === 'IN_PROGRESS');
  const started = study.status === 'IN_PROGRESS';
  const useContrast = started ? study.contrastUsed === true : contrast === 'yes';

  // contrast and film items (for the usage lines) and, for a finished scan, what was used
  const [usage, setUsage] = useState<StudyDetail['usage']>([]);
  useEffect(() => {
    let live = true;
    if (working) {
      void listConsumables({ q: '', kind: '', lowOnly: false, page: 1 }).then((result) => {
        if (!live) {
          return;
        }
        if (result.ok) {
          setItems(result.data.items.filter((i) => i.active));
        } else {
          setItemsFailed(true);
        }
      });
    } else {
      void loadStudy(row.id).then((result) => {
        if (live && result.ok) {
          setUsage(result.data.usage);
        }
      });
    }
    return () => {
      live = false;
    };
  }, [row.id, working]);

  async function run(step: 'consent' | 'start' | 'complete') {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setBusy(step);
    setError(null);
    if (step === 'consent') {
      const result = await recordConsent(study.id, note);
      if (result.ok) {
        const next = { ...study, consentRecorded: true };
        setStudy(next);
        onChanged(next);
      } else {
        setError(radiologyErrorMessage(result));
      }
    } else if (step === 'start') {
      const result = await startStudy(study.id, useContrast);
      if (result.ok) {
        setStudy(result.data);
        onChanged(result.data);
      } else {
        setError(radiologyErrorMessage(result));
      }
    } else {
      const usageLines: StudyUsageLine[] = lines
        .filter((l) => l.consumableId !== '')
        .map((l) => ({ consumableId: l.consumableId, quantity: Number(l.quantity) }));
      const result = await completeStudy(study.id, {
        ...(started ? {} : { contrastUsed: useContrast }),
        usage: usageLines,
      });
      if (result.ok) {
        const low = result.data.lowStock.map((i) => i.name).join(', ');
        onChanged(result.data.study);
        inFlight.current = false;
        onFinished(
          low ? `${copy.completed} ${fill(copy.lowStock, { items: low })}` : copy.completed,
        );
        return;
      }
      setError(radiologyErrorMessage(result));
    }
    inFlight.current = false;
    setBusy(null);
  }

  async function markNotDone() {
    if (inFlight.current) return;
    if (!reason.trim()) {
      setError(copy.notDoneNeedReason);
      return;
    }
    inFlight.current = true;
    setBusy('complete');
    setError(null);
    const result = await ipdSend('POST', `scans/${study.id}/not-done`, { reason: reason.trim() });
    inFlight.current = false;
    setBusy(null);
    if (result.ok) onFinished(copy.notDoneSaved);
    else setError(ipdErrorMessage(result));
  }

  const consentNeeded = useContrast && !study.consentRecorded;
  const quantitiesOk = lines.every(
    (l) => l.consumableId === '' || /^[1-9]\d{0,3}$/.test(l.quantity.trim()),
  );
  const chosen = new Set(lines.map((l) => l.consumableId).filter(Boolean));
  const finished = (
    <>
      {study.doneAt ? (
        <p className="type-label">
          {fill(copy.doneNote, {
            time: formatDateAndTime(study.doneAt),
            by: study.technicianName ? fill(copy.doneBy, { name: study.technicianName }) : '',
          })}
        </p>
      ) : null}
      {usage.length > 0 ? (
        <ul className="flex flex-col" aria-label={copy.usageHeading}>
          {usage.map((u) => (
            <li key={u.consumableId} className="type-label">
              {fill(copy.usageLine, { name: u.name, quantity: u.quantity, unit: u.unit })}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );

  return (
    <Modal
      title={fill(copy.dialogTitle, { scan: study.name, name: study.patient.name })}
      onClose={onClose}
      form
    >
      <div className="section-stack rad-dialog">
        <ScanStrip
          name={study.patient.name}
          uhid={study.patient.uhid}
          scan={study.name}
          kind={study.modality ? (kinds[study.modality] ?? study.modality) : undefined}
        />
        <DetailsList
          rows={[
            {
              label: copy.doctorRow,
              value: study.doctorName ?? staffCopy.investigations.scanOrder.walkIn,
            },
            ...(row.inpatient ? [{ label: copy.whereRow, value: whereLine(row) }] : []),
            {
              label: copy.statusRow,
              value: (
                <Badge variant={STATUS_VARIANT[study.status]}>
                  {status[study.status] ?? study.status}
                </Badge>
              ),
            },
          ]}
        />
        {error ? <Alert tone="danger">{error}</Alert> : null}

        {working ? (
          <>
            <fieldset disabled={busy !== null} className="dialog-group">
              <legend className="type-label-strong">{copy.consentGroup}</legend>
              <p className="type-label text-muted-foreground">{copy.consentGroupHint}</p>
              {study.contrastPossible ? (
                <>
                  <p className="type-label">{copy.contrastQuestion}</p>
                  <Segmented
                    label={copy.contrastHeading}
                    variant="chips"
                    options={[
                      { value: 'no', label: copy.contrastNo },
                      { value: 'yes', label: copy.contrastYes },
                    ]}
                    value={useContrast ? 'yes' : 'no'}
                    onChange={(value) => {
                      if (!started) {
                        setContrast(value as 'yes' | 'no');
                        setError(null);
                      }
                    }}
                  />
                  {useContrast ? (
                    study.consentRecorded ? (
                      <p role="status" className="type-label">
                        {copy.consentRecorded}
                      </p>
                    ) : (
                      <div className="section-stack">
                        <p className="type-label text-muted-foreground">{copy.consentMissing}</p>
                        <InputField
                          label={copy.consentNoteLabel}
                          hint={copy.consentNoteHint}
                          value={note}
                          maxLength={300}
                          autoComplete="off"
                          onChange={(e) => setNote(e.target.value)}
                        />
                        <div>
                          <Button
                            type="button"
                            variant="outline"
                            className="touch-target"
                            onClick={() => void run('consent')}
                          >
                            {busy === 'consent' ? copy.consentSaving : copy.consentRecord}
                          </Button>
                        </div>
                      </div>
                    )
                  ) : null}
                </>
              ) : (
                <p className="type-label text-muted-foreground">{copy.contrastNotPossible}</p>
              )}
            </fieldset>

            <fieldset disabled={busy !== null} className="dialog-group">
              <legend className="type-label-strong">{copy.usageGroup}</legend>
              <p className="type-label text-muted-foreground">{copy.usageGroupHint}</p>
              {itemsFailed ? <Alert tone="danger">{copy.stockLoadError}</Alert> : null}
              {items && items.length === 0 ? (
                <p className="type-label text-muted-foreground">{copy.usageNoItems}</p>
              ) : null}
              {lines.length === 0 && items && items.length > 0 ? (
                <p className="type-label text-muted-foreground">{copy.usageNone}</p>
              ) : null}
              {lines.map((line) => (
                <div key={line.key} className="usage-row">
                  <SelectField
                    label={copy.usageItemLabel}
                    value={line.consumableId}
                    onChange={(e) =>
                      setLines((cur) =>
                        cur.map((l) =>
                          l.key === line.key ? { ...l, consumableId: e.target.value } : l,
                        ),
                      )
                    }
                  >
                    <option value="">{copy.usageChoose}</option>
                    {(items ?? [])
                      .filter((i) => i.id === line.consumableId || !chosen.has(i.id))
                      .filter((i) => useContrast || i.kind !== 'CONTRAST')
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name} ({fill(copy.usageOnHand, { onHand: i.onHand, unit: i.unit })})
                        </option>
                      ))}
                  </SelectField>
                  <InputField
                    label={copy.usageQuantityLabel}
                    inputMode="numeric"
                    value={line.quantity}
                    maxLength={4}
                    autoComplete="off"
                    onChange={(e) =>
                      setLines((cur) =>
                        cur.map((l) =>
                          l.key === line.key ? { ...l, quantity: e.target.value } : l,
                        ),
                      )
                    }
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setLines((cur) => cur.filter((l) => l.key !== line.key))}
                  >
                    {copy.usageRemove}
                  </Button>
                </div>
              ))}
              {items && items.length > 0 ? (
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      setLines((cur) => [
                        ...cur,
                        { key: (keyRef.current += 1), consumableId: '', quantity: '1' },
                      ])
                    }
                  >
                    {copy.usageAdd}
                  </Button>
                </div>
              ) : null}
            </fieldset>

            <fieldset disabled={busy !== null} className="dialog-group">
              <legend className="type-label-strong">{copy.statusGroup}</legend>
              {!started ? (
                <p className="type-label text-muted-foreground">{copy.startHint}</p>
              ) : null}
              <p className="type-label text-muted-foreground">{copy.completeHint}</p>
              {row.inpatient ? (
                <p className="type-label text-muted-foreground">{copy.notDoneHint}</p>
              ) : null}
              {reasonOpen ? (
                <InputField
                  label={copy.notDoneReason}
                  required
                  value={reason}
                  maxLength={160}
                  autoComplete="off"
                  onChange={(e) => setReason(e.target.value)}
                />
              ) : null}
            </fieldset>
            <FormActions footer>
              <Button
                type="button"
                variant="outline"
                className="touch-target"
                disabled={busy !== null}
                onClick={() => (reasonOpen ? setReasonOpen(false) : onClose())}
              >
                {reasonOpen ? copy.cancel : copy.close}
              </Button>
              {reasonOpen ? (
                <Button
                  type="button"
                  variant="destructive"
                  className="touch-target"
                  disabled={busy !== null}
                  onClick={() => void markNotDone()}
                >
                  {copy.notDoneConfirm}
                </Button>
              ) : (
                <>
                  {row.inpatient ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="touch-target"
                      disabled={busy !== null}
                      onClick={() => setReasonOpen(true)}
                    >
                      {copy.notDone}
                    </Button>
                  ) : null}
                  {!started ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="touch-target"
                      disabled={busy !== null || consentNeeded}
                      onClick={() => void run('start')}
                    >
                      {busy === 'start' ? copy.starting : copy.start}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    className="touch-target"
                    disabled={busy !== null || consentNeeded || !quantitiesOk}
                    aria-busy={busy === 'complete'}
                    onClick={() => void run('complete')}
                  >
                    {busy === 'complete' ? copy.completing : copy.complete}
                  </Button>
                </>
              )}
            </FormActions>
          </>
        ) : study.status === 'DONE' || study.status === 'REPORTED' ? (
          <ReportPanel study={row} rights={report} onChanged={onChanged} onClose={onClose}>
            {finished}
          </ReportPanel>
        ) : (
          <>
            {finished}
            <FormActions footer>
              <Button type="button" className="touch-target" onClick={onClose}>
                {copy.close}
              </Button>
            </FormActions>
          </>
        )}
      </div>
    </Modal>
  );
}
