'use client';

import { useState } from 'react';
import { SelectField } from '@/components/ui/field';
import { staffCopy } from '@/config/staff-copy';
import { formatDate } from '@/lib/format-datetime';
import { billingGet } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import type { CounterBatch } from '@/lib/pharmacy/counter-types';

const copy = staffCopy.pharmacy.billing.counter.basket.batchMenu;

/**
 * "Change batch" on a basket line. The batches come from the API when the menu is opened (outside the expiry stop
 * window, earliest expiry first); the choice is sent as the line's batch and the API checks it again. Empty means the
 * API picks, earliest expiry first.
 */
export function CounterBatchPicker({
  medicineId,
  medicineName,
  value,
  disabled,
  onChange,
}: {
  medicineId: string;
  medicineName: string;
  value: string;
  disabled?: boolean;
  onChange: (batchId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [batches, setBatches] = useState<CounterBatch[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && batches === null) {
      void billingGet<{ items: CounterBatch[] }>(`counter/medicines/${medicineId}/batches`).then(
        (r) => {
          if (r.ok) {
            setBatches(r.data.items);
            setError(null);
          } else {
            setError(billingErrorMessage(r));
          }
        },
      );
    }
  }

  return (
    <div className="pb-line-batch" data-testid="pb-batch-menu">
      <button
        type="button"
        className="type-small text-primary underline-offset-4 hover:underline"
        aria-expanded={open}
        disabled={disabled}
        onClick={toggle}
        data-testid="pb-batch-toggle"
      >
        {open ? copy.hide : copy.change}
      </button>
      {open ? (
        <div className="pb-line-extras">
          {error ? (
            <p role="alert" className="type-small text-destructive">
              {error}
            </p>
          ) : (
            <SelectField
              label={copy.label}
              aria-label={`${copy.label} ${medicineName}`}
              value={value}
              disabled={disabled || batches === null}
              data-testid="pb-batch-select"
              onChange={(e) => onChange(e.target.value)}
            >
              <option value="">{copy.automatic}</option>
              {(batches ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {copy.option
                    .replace('{batch}', b.batchNumber)
                    .replace('{date}', formatDate(b.expiryDate))
                    .replace('{units}', String(b.units))}
                </option>
              ))}
            </SelectField>
          )}
        </div>
      ) : null}
    </div>
  );
}
