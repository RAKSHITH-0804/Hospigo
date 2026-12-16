'use client';

import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatClock } from '@/lib/opd/clinical-format';
import { ABORTED_CODE } from '@/lib/patients/client';
import { loadPendingScans } from '@/lib/radiology/client';
import type { PendingScansResponse, PendingScanVisit } from '@/lib/radiology/types';

const copy = staffCopy.radiology.orders;
const kinds = staffCopy.radiology.modalities;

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
}: {
  initial: PendingScansResponse;
  refreshSeconds: number;
}) {
  const [items, setItems] = useState<PendingScanVisit[]>(initial.items);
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
      {items.length === 0 ? (
        <EmptyState title={copy.empty} description={copy.emptyDescription} />
      ) : (
        <>
          <DataTable<Row>
            ariaLabel={copy.title}
            columns={columns}
            rows={asRows(items)}
            stackOnPhone
          />
          <p className="type-small text-muted-foreground" aria-live="polite">
            {copy.updatedAt.replace('{time}', formatClock(updatedAt))}
          </p>
        </>
      )}
    </div>
  );
}
