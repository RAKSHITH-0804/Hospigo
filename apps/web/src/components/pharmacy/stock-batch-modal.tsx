'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField, TextareaField } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { ErrorState } from '@/components/states/error-state';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import { newIdempotencyKey } from '@/lib/opd/client';
import { adjustBatch, getBatch } from '@/lib/pharmacy/stock-client';
import { stockErrorMessage } from '@/lib/pharmacy/stock-errors';
import { breakdownText, dateText, totalUnitsText, unitWord } from '@/lib/pharmacy/stock-format';
import type { BatchDetail, BatchStatus, MovementRow } from '@/lib/pharmacy/stock-types';

const copy = staffCopy.pharmacy.stock.batch;
const statusCopy = staffCopy.pharmacy.stock.batches;

export const STATUS_VARIANT: Record<BatchStatus, BadgeVariant> = {
  OK: 'success',
  EXPIRING_SOON: 'warning',
  EXPIRED: 'danger',
  EMPTY: 'neutral',
  NEGATIVE: 'danger',
};

const WHOLE = /^\d{1,7}$/;

/**
 * One batch: its facts, its history and (for people who may) the small "correct this batch" form.
 * The API checks the permission and the numbers again; a wrong correction is refused there.
 */
export function StockBatchModal({
  batchId,
  canAdjust,
  onClose,
  onChanged,
}: {
  batchId: string;
  canAdjust: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [batch, setBatch] = useState<BatchDetail | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [tick, setTick] = useState(0);
  const [direction, setDirection] = useState<'plus' | 'minus'>('minus');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const key = useRef(newIdempotencyKey());
  const busy = useRef(false);

  useEffect(() => {
    let live = true;
    setLoadError(false);
    void getBatch(batchId).then((result) => {
      if (!live) return;
      if (result.ok) setBatch(result.data);
      else setLoadError(true);
    });
    return () => {
      live = false;
    };
  }, [batchId, tick]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || !batch) return;
    const n = WHOLE.test(quantity.trim()) ? Number(quantity.trim()) : 0;
    if (n < 1) {
      setError(copy.adjustNeedQuantity);
      return;
    }
    if (reason.trim() === '') {
      setError(copy.adjustNeedReason);
      return;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    const result = await adjustBatch(batch.id, {
      delta: direction === 'plus' ? n : -n,
      reason: reason.trim(),
      idempotencyKey: key.current,
    });
    busy.current = false;
    setSaving(false);
    if (!result.ok) {
      setError(stockErrorMessage(result));
      return;
    }
    setBatch(result.data);
    setQuantity('');
    setReason('');
    setSaved(true);
    key.current = newIdempotencyKey(); // the next correction is a new request
    onChanged();
  }

  const title = batch
    ? copy.title.replace('{batch}', batch.batchNumber)
    : copy.title.replace('{batch}', '…');

  return (
    <Modal
      wide
      title={title}
      onClose={onClose}
      form
      footer={
        batch && !loadError ? (
          <>
            <Button type="button" variant="outline" onClick={onClose}>
              {copy.close}
            </Button>
            {canAdjust ? (
              <Button
                type="submit"
                form="ph-adjust-form"
                disabled={saving}
                className="touch-target"
              >
                {saving ? copy.adjustSaving : copy.adjustSave}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {loadError ? (
        <ErrorState message={copy.loadError} onRetry={() => setTick((n) => n + 1)} />
      ) : !batch ? (
        <p className="type-label text-muted-foreground">{copy.loading}</p>
      ) : (
        <div className="section-stack">
          <dl className="form-grid">
            <Fact label={copy.facts.medicine}>
              <span className="type-label-strong">{batch.medicineName}</span>
              <span className="type-small text-muted-foreground"> {batch.medicineCode}</span>
            </Fact>
            <Fact label={copy.facts.expiry}>
              {dateText(batch.expiryDate)}{' '}
              <Badge variant={STATUS_VARIANT[batch.status]}>
                {statusCopy.status[batch.status] ?? batch.status}
              </Badge>
            </Fact>
            <Fact label={copy.facts.quantity}>
              {breakdownText(batch.breakdown, batch)}
              <span className="type-small block text-muted-foreground">
                {totalUnitsText(batch.quantityUnits, batch)}
              </span>
            </Fact>
            <Fact label={copy.facts.mrp}>{formatPaise(batch.mrpPerPackPaise)}</Fact>
            {batch.canSeeCost && batch.costPerPackPaise !== undefined ? (
              <Fact label={copy.facts.cost}>{formatPaise(batch.costPerPackPaise)}</Fact>
            ) : null}
          </dl>

          {canAdjust ? (
            <form
              id="ph-adjust-form"
              className="section-stack"
              noValidate
              aria-label={copy.adjustTitle}
              onSubmit={(event) => void onSubmit(event)}
            >
              <h3 className="type-label-strong">{copy.adjustTitle}</h3>
              <p className="type-small text-muted-foreground">{copy.adjustHint}</p>
              {error ? <Alert tone="danger">{error}</Alert> : null}
              {saved && !error ? <Alert tone="success">{copy.adjustSaved}</Alert> : null}
              <fieldset disabled={saving} className="form-grid">
                <SelectField
                  label={copy.adjustDirection}
                  value={direction}
                  onChange={(event) => {
                    setDirection(event.target.value as 'plus' | 'minus');
                    setSaved(false);
                  }}
                >
                  <option value="minus">{copy.adjustMinus}</option>
                  <option value="plus">{copy.adjustPlus}</option>
                </SelectField>
                <InputField
                  label={copy.adjustQuantity.replace('{unit}', unitWord(batch.unit))}
                  inputMode="numeric"
                  value={quantity}
                  maxLength={7}
                  onChange={(event) => {
                    setQuantity(event.target.value);
                    setSaved(false);
                    setError(null);
                  }}
                />
                <TextareaField
                  label={copy.adjustReason}
                  value={reason}
                  maxLength={200}
                  rows={2}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setSaved(false);
                    setError(null);
                  }}
                />
              </fieldset>
            </form>
          ) : null}

          <section className="section-stack" aria-label={copy.historyTitle}>
            <h3 className="type-label-strong">{copy.historyTitle}</h3>
            {batch.movements.length === 0 ? (
              <p className="type-small text-muted-foreground">{copy.historyEmpty}</p>
            ) : (
              <DataTable<MovementRow>
                ariaLabel={copy.historyTitle}
                columns={historyColumns()}
                rows={batch.movements}
                stackOnPhone
              />
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="type-small text-muted-foreground">{label}</dt>
      <dd className="type-label">{children}</dd>
    </div>
  );
}

function historyColumns(): DataTableColumn<MovementRow>[] {
  const c = copy.historyColumns;
  return [
    {
      id: 'when',
      header: c.when,
      nowrap: true,
      cell: (m) => formatDateTime(m.createdAt),
    },
    { id: 'what', header: c.what, cell: (m) => copy.movementTypes[m.type] ?? m.type },
    {
      id: 'change',
      header: c.change,
      cell: (m) => `${m.quantityDelta > 0 ? '+' : ''}${m.quantityDelta}`,
    },
    { id: 'after', header: c.after, hideOnPhone: true, cell: (m) => String(m.quantityAfter) },
    { id: 'reason', header: c.reason, hideOnPhone: true, cell: (m) => m.reason ?? '' },
  ];
}
