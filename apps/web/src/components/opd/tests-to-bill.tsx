'use client';

import { Alert } from '@/components/ui/alert';
import { RefreshCw } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { TestsBillPanel } from '@/components/opd/tests-bill-panel';
import { EmptyState } from '@/components/states/empty-state';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { PersonCell } from '@/components/ui/person-cell';
import { TokenChip } from '@/components/ui/token-chip';
import { staffCopy } from '@/config/staff-copy';
import { fill, formatClock } from '@/lib/opd/clinical-format';
import { billTests, loadPendingTests, markTestsNotTaken } from '@/lib/opd/tests-client';
import type { PendingTestsResponse, PendingVisit } from '@/lib/opd/tests-types';
import type { PaymentModesResponse } from '@/lib/opd/types';
import { ABORTED_CODE, type PatientsApiResult } from '@/lib/patients/client';
import { printPaths } from '@/lib/print/direct-print';
import {
  billHub,
  billScansAsTests,
  loadHubPending,
  loadPendingScans,
} from '@/lib/radiology/client';
import { EMPTY_VALUE } from '@/lib/patients/format';
import { NewScanOrder } from '@/components/investigations/new-scan-order';

const copy = staffCopy.opd.tests.reception;
const hubCopy = staffCopy.investigations;

/** The calls of each way of billing (a screen component may not receive functions from a server page, so it gets a name). */
const MODES = {
  opd: {
    load: loadPendingTests,
    submit: billTests,
    notTaken: markTestsNotTaken,
    print: printPaths.testsReceipt,
  },
  combined: {
    load: loadHubPending,
    submit: billHub,
    notTaken: markTestsNotTaken,
    print: (_visitId: string, billId: string) => printPaths.investigationReceipt(billId),
  },
  scans: {
    load: loadPendingScans as () => Promise<PatientsApiResult<PendingTestsResponse>>,
    submit: billScansAsTests,
    // the scan-only desk bills with Radiology rights: it has no "not taken" without a bill
    notTaken: undefined,
    print: (_visitId: string, billId: string) => printPaths.investigationReceipt(billId),
  },
} as const;

type Row = PendingVisit & { id: string };
const asRows = (items: PendingVisit[]): Row[] => items.map((i) => ({ ...i, id: i.visitId }));

/**
 * Reception "Tests to bill": the tests doctors have ordered and nobody has billed yet. Pick a
 * patient, tick the tests (and scans) they will take, take payment, print the receipt: all in the same panel. The first
 * list comes from the server and is refreshed every few seconds (a setting) and on demand; a failed refresh keeps the
 * list on screen. The Investigations page passes the calls that bill lab tests and scans together.
 */
export function TestsToBill({
  tabs,
  initial,
  paymentModes,
  refreshSeconds,
  mode = 'opd',
  wording,
  canCreateScanOrder = false,
  scansLocked = false,
}: {
  /** The sections of the page, drawn under its heading. */
  tabs?: ReactNode;
  initial: PendingTestsResponse;
  paymentModes: Omit<PaymentModesResponse, 'defaultCode'> & { defaultCode: string };
  refreshSeconds: number;
  /** Which calls bill: the OPD lab tests, the Investigations page (lab tests and scans together) or the scan-only desk. */
  mode?: keyof typeof MODES;
  wording?: ComponentProps<typeof TestsBillPanel>['wording'];
  /** Shows "New scan order" (the reception raises a scan without a consultation). */
  canCreateScanOrder?: boolean;
  /** The person does not hold the scan collecting right. */
  scansLocked?: boolean;
}) {
  const { load: loadPending, submit: submitBill, notTaken, print: printPath } = MODES[mode];
  const [items, setItems] = useState<PendingVisit[]>(initial.items);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // the visit just billed: its panel stays on screen (Paid, Print receipt) although the list no longer holds it
  const [billedVisit, setBilledVisit] = useState<PendingVisit | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date>(() => new Date());
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [scanOrderOpen, setScanOrderOpen] = useState(false);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setRefreshing(true);
    const result = await loadPending();
    inFlight.current = false;
    setRefreshing(false);
    if (result.ok) {
      setItems(result.data.items);
      setUpdatedAt(new Date());
      setRefreshFailed(false);
    } else if (result.code !== ABORTED_CODE) {
      setRefreshFailed(true);
    }
  }, [loadPending]);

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

  const selected =
    items.find((i) => i.visitId === selectedId) ??
    (billedVisit && billedVisit.visitId === selectedId ? billedVisit : null);

  const columns: DataTableColumn<Row>[] = [
    {
      id: 'token',
      header: copy.colToken,
      cell: (v) => (v.token ? <TokenChip>{v.token}</TokenChip> : EMPTY_VALUE),
    },
    {
      id: 'patient',
      header: copy.colPatient,
      cell: (v) => <PersonCell id={v.patient.id} name={v.patient.name} detail={v.patient.uhid} />,
    },
    {
      id: 'doctor',
      header: copy.colDoctor,
      nowrap: true,
      cell: (v) => (
        <span className="inline-flex flex-wrap items-center gap-[var(--space-1)]">
          {v.doctor ? v.doctor.name : hubCopy.scanOrder.walkIn}
          {v.scanOrder?.emergency ? (
            <Badge variant="danger">{hubCopy.scanOrder.emergency}</Badge>
          ) : null}
        </span>
      ),
    },
    {
      id: 'tests',
      header: copy.colTests,
      cell: (v) => (
        <span className="type-label flex flex-wrap items-center gap-x-[var(--space-2)]">
          {v.orders.map((o) => (
            <span key={o.id} className="inline-flex items-center gap-[var(--space-1)]">
              {o.name}
              {o.category === 'RADIOLOGY' ? <Badge variant="info">{hubCopy.scanTag}</Badge> : null}
            </span>
          ))}
        </span>
      ),
    },
    {
      id: 'actions',
      header: copy.colOpen,
      cell: (v) => (
        <Button
          type="button"
          size="sm"
          variant={selectedId === v.visitId ? 'outline' : 'default'}
          aria-label={fill(copy.openLabel, { name: v.patient.name })}
          onClick={() => {
            setBilledVisit(null);
            setSelectedId(v.visitId);
          }}
        >
          {copy.open}
        </Button>
      ),
    },
  ];

  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <>
            {canCreateScanOrder ? (
              <Button type="button" className="touch-target" onClick={() => setScanOrderOpen(true)}>
                {hubCopy.scanOrder.newButton}
              </Button>
            ) : null}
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
      {tabs}
      {refreshFailed ? <Alert tone="danger">{copy.refreshFailed}</Alert> : null}
      {scanOrderOpen ? (
        <NewScanOrder
          onClose={() => setScanOrderOpen(false)}
          onCreated={() => {
            setScanOrderOpen(false);
            void refresh();
          }}
        />
      ) : null}

      <div className={selected ? 'list-with-panel' : 'list-only'}>
        <Panel
          table
          title={copy.title}
          className="rad-list"
          action={
            <p className="type-small text-muted-foreground" role="status">
              {fill(copy.summary, { count: items.length })} ·{' '}
              {fill(copy.updatedAt, { time: formatClock(updatedAt) })}
            </p>
          }
        >
          {items.length > 0 ? (
            <DataTable
              columns={columns}
              rows={asRows(items)}
              ariaLabel={copy.title}
              stacksBelow="tight"
              selectedId={selectedId ?? undefined}
            />
          ) : null}
          {items.length === 0 && !selected ? (
            <EmptyState title={copy.emptyTitle} description={copy.emptyDescription} />
          ) : null}
        </Panel>
        {selected ? (
          <TestsBillPanel
            key={selected.visitId}
            visit={selected}
            paymentModes={paymentModes}
            submitBill={submitBill}
            submitNotTaken={notTaken}
            onDeclined={() => {
              setBilledVisit(selected);
              void refresh();
            }}
            printPath={printPath}
            wording={wording}
            scansLocked={scansLocked}
            onClose={() => {
              setSelectedId(null);
              setBilledVisit(null);
            }}
            onReload={() => void refresh()}
            onBilled={() => {
              setBilledVisit(selected);
              void refresh();
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
