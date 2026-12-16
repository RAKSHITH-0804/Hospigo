'use client';

import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TestsBillPanel } from '@/components/opd/tests-bill-panel';
import { DirectPrintButton } from '@/components/print/direct-print-button';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { fill, formatClock } from '@/lib/opd/clinical-format';
import type { billTests } from '@/lib/opd/tests-client';
import type { BillTestsResponse } from '@/lib/opd/tests-types';
import type { PaymentModesResponse } from '@/lib/opd/types';
import { ABORTED_CODE } from '@/lib/patients/client';
import { printPaths } from '@/lib/print/direct-print';
import { billScans, loadPendingScans } from '@/lib/radiology/client';
import type { PendingScansResponse, PendingScanVisit } from '@/lib/radiology/types';

const copy = staffCopy.radiology.orders;
const billCopy = staffCopy.radiology.billPanel;
const kinds = staffCopy.radiology.modalities;

type PaymentModes = Omit<PaymentModesResponse, 'defaultCode'> & { defaultCode: string };
type Done = { patientName: string; result: BillTestsResponse };

/** The OPD bill panel sends one function to bill; for scans it is the Radiology route (same answer shape, no orders). */
const submitScanBill: typeof billTests = async (visitId, payload) => {
  const result = await billScans(visitId, payload);
  return result.ok
    ? {
        ok: true,
        data: {
          replayed: result.data.replayed,
          visitId: result.data.visitId,
          bill: result.data.bill,
          orders: [],
        },
      }
    : result;
};

type Row = PendingScanVisit & { id: string };
const asRows = (items: PendingScanVisit[]): Row[] => items.map((i) => ({ ...i, id: i.visitId }));

/**
 * Radiology, Scans to bill: the scans doctors have ordered and nobody has billed yet, oldest first, with the price in
 * force now. The first list comes from the server and is refreshed every few seconds (a setting) and on demand; a
 * failed refresh keeps the list on screen.
 */
export function ScansToBill({
  initial,
  refreshSeconds,
  paymentModes,
}: {
  initial: PendingScansResponse;
  refreshSeconds: number;
  /** Present only for a person who may bill and take payment; the list alone is shown otherwise. */
  paymentModes: PaymentModes | null;
}) {
  const [items, setItems] = useState<PendingScanVisit[]>(initial.items);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date>(() => new Date());
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setRefreshing(true);
    const result = await loadPendingScans();
    inFlight.current = false;
    setRefreshing(false);
    if (result.ok) {
      setItems(result.data.items);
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

  const selected = items.find((i) => i.visitId === selectedId) ?? null;

  const columns: DataTableColumn<Row>[] = [
    {
      id: 'token',
      header: copy.columns.token,
      cell: (v) => <span className="type-label-strong">{v.token ?? copy.unknownToken}</span>,
    },
    {
      id: 'patient',
      header: copy.columns.patient,
      cell: (v) => (
        <div className="flex flex-col">
          <span className="type-label-strong">{v.patient.name}</span>
          <span className="type-small text-muted-foreground">{v.patient.uhid}</span>
        </div>
      ),
    },
    { id: 'doctor', header: copy.columns.doctor, hideOnPhone: true, cell: (v) => v.doctor.name },
    {
      id: 'scans',
      header: copy.columns.scans,
      cell: (v) => (
        <ul className="flex flex-col">
          {v.orders.map((o) => (
            <li key={o.id} className="type-label">
              {o.name}
              {o.modality ? (
                <span className="type-small text-muted-foreground">
                  {' · '}
                  {kinds[o.modality] ?? o.modality}
                </span>
              ) : null}
              {o.pricePaise === null ? (
                <span className="type-small text-destructive">
                  {' · '}
                  {copy.noPrice}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ),
    },
    {
      id: 'total',
      header: copy.columns.total,
      nowrap: true,
      cell: (v) => formatPaise(v.totalPaise),
    },
    {
      id: 'ordered',
      header: copy.columns.ordered,
      hideOnPhone: true,
      nowrap: true,
      cell: (v) => formatClock(new Date(v.orders[0]?.orderedAt ?? '')),
    },
    ...(paymentModes
      ? [
          {
            id: 'actions',
            header: '',
            cell: (v) => (
              <Button
                type="button"
                className="touch-target"
                variant={selectedId === v.visitId ? 'outline' : 'default'}
                aria-label={fill(billCopy.openLabel, { name: v.patient.name })}
                onClick={() => {
                  setDone(null);
                  setSelectedId(v.visitId);
                }}
              >
                {billCopy.open}
              </Button>
            ),
          } satisfies DataTableColumn<Row>,
        ]
      : []),
  ];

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
            disabled={refreshing}
            onClick={() => void refresh()}
          >
            <RefreshCw aria-hidden="true" />
            {refreshing ? copy.refreshing : copy.refresh}
          </Button>
        }
      />
      {refreshFailed ? <Alert tone="danger">{copy.loadErrorTitle}</Alert> : null}

      {done ? (
        <Card>
          <CardHeader>
            <CardTitle>{billCopy.doneTitle}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-[var(--space-3)]">
            <p role="status" className="type-label">
              {fill(billCopy.doneLine, {
                name: done.patientName,
                bill: done.result.bill.billNumber,
              })}
              {done.result.bill.receipts?.[0]
                ? ` · ${fill(billCopy.doneReceipt, { number: done.result.bill.receipts[0].receiptNumber })}`
                : ''}
            </p>
            <div className="flex flex-wrap gap-[var(--space-2)]">
              <DirectPrintButton
                path={printPaths.radiologyReceipt(done.result.bill.id)}
                label={billCopy.printReceipt}
                variant="default"
                size="default"
              />
              <Button
                type="button"
                variant="outline"
                className="touch-target"
                onClick={() => setDone(null)}
              >
                {billCopy.backToList}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {items.length === 0 && !done ? (
        <EmptyState title={copy.empty} description={copy.emptyDescription} />
      ) : null}

      {items.length > 0 ? (
        <div className="grid gap-[var(--space-4)] lg:grid-cols-2">
          <div className="flex flex-col gap-[var(--space-2)]">
            <DataTable<Row>
              ariaLabel={copy.title}
              columns={columns}
              rows={asRows(items)}
              selectedId={selectedId ?? undefined}
              stackOnPhone
            />
            <p className="type-small text-muted-foreground" aria-live="polite">
              {copy.updatedAt.replace('{time}', formatClock(updatedAt))}
            </p>
          </div>
          {selected && paymentModes ? (
            <TestsBillPanel
              key={selected.visitId}
              visit={selected}
              paymentModes={paymentModes}
              submitBill={submitScanBill}
              wording={billCopy}
              onClose={() => setSelectedId(null)}
              onReload={() => void refresh()}
              onBilled={(result) => {
                setDone({ patientName: selected.patient.name, result });
                setSelectedId(null);
                void refresh();
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
