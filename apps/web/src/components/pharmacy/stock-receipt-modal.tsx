'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Modal } from '@/components/ui/modal';
import { ErrorState } from '@/components/states/error-state';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { getReceipt } from '@/lib/pharmacy/stock-client';
import { dateText, entryUnitWord } from '@/lib/pharmacy/stock-format';
import type { ReceiptDetail, ReceiptLineView } from '@/lib/pharmacy/stock-types';

const copy = staffCopy.pharmacy.stock.receipts;
const batchCopy = staffCopy.pharmacy.stock.batch;

/** One goods receipt, read only: the supplier invoice and what each line added to stock. */
export function StockReceiptModal({
  receiptId,
  onClose,
}: {
  receiptId: string;
  onClose: () => void;
}) {
  const [receipt, setReceipt] = useState<ReceiptDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    setFailed(false);
    void getReceipt(receiptId).then((result) => {
      if (!live) return;
      if (result.ok) setReceipt(result.data);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [receiptId, tick]);

  const c = copy.lineColumns;
  const columns: DataTableColumn<ReceiptLineView & { id: string }>[] = [
    {
      id: 'medicine',
      header: c.medicine,
      cell: (l) => (
        <div className="flex flex-col">
          <span className="type-label-strong">{l.medicineName}</span>
          <span className="type-small text-muted-foreground">{l.medicineCode}</span>
        </div>
      ),
    },
    { id: 'batch', header: c.batch, cell: (l) => l.batchNumber },
    { id: 'expiry', header: c.expiry, nowrap: true, cell: (l) => dateText(l.expiryDate) },
    {
      id: 'received',
      header: c.received,
      cell: (l) =>
        copy.receivedAs
          .replace('{n}', String(l.enteredQuantity))
          .replace('{unit}', entryUnitWord(l.enteredUnit, { ...l, unit: null, packUnit: null })),
    },
    { id: 'free', header: c.free, hideOnPhone: true, cell: (l) => String(l.freeQuantity) },
    {
      id: 'price',
      align: 'end',
      header: c.price,
      hideOnPhone: true,
      cell: (l) => formatPaise(l.enteredPricePaise),
    },
    { id: 'total', align: 'end', header: c.total, cell: (l) => formatPaise(l.lineTotalPaise) },
  ];

  return (
    <Modal
      wide
      title={copy.detailTitle.replace('{invoice}', receipt?.supplierInvoiceNo ?? '…')}
      onClose={onClose}
      form
    >
      {failed ? (
        <ErrorState message={batchCopy.loadError} onRetry={() => setTick((n) => n + 1)} />
      ) : !receipt ? (
        <p className="type-label text-muted-foreground">{batchCopy.loading}</p>
      ) : (
        <div className="section-stack">
          <p className="type-label">
            {receipt.supplierName} · {dateText(receipt.receivedDate)} ·{' '}
            <strong>{formatPaise(receipt.totalPaise)}</strong>
          </p>
          {receipt.note ? (
            <p className="type-small text-muted-foreground">
              {copy.note}: {receipt.note}
            </p>
          ) : null}
          <DataTable<ReceiptLineView & { id: string }>
            ariaLabel={copy.detailTitle.replace('{invoice}', receipt.supplierInvoiceNo)}
            columns={columns}
            rows={receipt.lines.map((l) => ({ ...l, id: `${l.lineNo}` }))}
            stacksBelow="medium"
            stackOnPhone
          />
          <div className="settings-actions">
            <Button type="button" variant="outline" onClick={onClose}>
              {copy.close}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
