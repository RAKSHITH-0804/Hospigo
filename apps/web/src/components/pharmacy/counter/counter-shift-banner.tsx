'use client';

import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputField, SelectField } from '@/components/ui/field';
import { staffCopy } from '@/config/staff-copy';
import { billingGet, billingSend } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import { paiseOfInput, timeText } from '@/lib/pharmacy/billing-format';
import type { CounterRow } from '@/lib/pharmacy/billing-types';
import type { ShiftNow } from '@/lib/pharmacy/counter-types';

const copy = staffCopy.pharmacy.billing.counter.shift;

/** The shift line above the counter: the open shift, or a small form to open one. */
export function CounterShiftBanner({
  initial,
  counters,
}: {
  initial: ShiftNow;
  counters: CounterRow[];
}) {
  const [shift, setShift] = useState(initial);
  const [list, setList] = useState(counters);
  const free = list.filter((c) => c.active && !c.busy);
  const [counterId, setCounterId] = useState('');
  const [float, setFloat] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function open(event: FormEvent) {
    event.preventDefault();
    const cents = paiseOfInput(float);
    if (!counterId || cents === null) {
      setError(staffCopy.pharmacy.billing.counter.pay.badAmount);
      return;
    }
    setBusy(true);
    setError(null);
    const res = await billingSend<{ id: string; counterName: string | null; openedAt: string }>(
      'POST',
      'shifts/open',
      { counterId, openingFloatPaise: cents },
    );
    setBusy(false);
    if (!res.ok) {
      setError(billingErrorMessage(res));
      const again = await billingGet<{ items: CounterRow[] }>('counters');
      if (again.ok) setList(again.data.items);
      return;
    }
    setShift({ id: res.data.id, counterName: res.data.counterName, openedAt: res.data.openedAt });
  }

  if (shift.id) {
    return (
      <p className="pb-shift" data-testid="pb-shift-open">
        <Badge variant="navy">{copy.title}</Badge>{' '}
        {copy.open
          .replace('{time}', shift.openedAt ? timeText(shift.openedAt) : '')
          .replace('{counter}', shift.counterName ?? '')}
      </p>
    );
  }

  return (
    <section className="pb-panel" aria-labelledby="pb-shift-title" data-testid="pb-shift-none">
      <p className="type-small">
        <strong id="pb-shift-title">{copy.title}.</strong> {copy.none} {copy.noneHint}
      </p>
      {free.length === 0 ? (
        <p className="type-small text-muted-foreground">{copy.noCounters}</p>
      ) : (
        <form onSubmit={open} className="pb-shift-form">
          <SelectField
            label={copy.counter}
            value={counterId}
            onChange={(e) => setCounterId(e.target.value)}
            data-testid="pb-shift-counter"
          >
            <option value="">{copy.chooseCounter}</option>
            {free.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <InputField
            label={copy.float}
            inputMode="decimal"
            value={float}
            onChange={(e) => setFloat(e.target.value)}
          />
          <div className="flex items-end">
            <Button type="submit" disabled={busy || !counterId}>
              {copy.openButton}
            </Button>
          </div>
        </form>
      )}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </section>
  );
}
