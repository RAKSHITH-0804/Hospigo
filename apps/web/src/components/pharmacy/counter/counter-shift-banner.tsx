'use client';

import { useState, type FormEvent } from 'react';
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
      <p className="pb-shift-bar" data-testid="pb-shift-open">
        <Badge variant="navy">{copy.title}</Badge>
        <span className="type-small">
          {copy.open
            .replace('{time}', shift.openedAt ? timeText(shift.openedAt) : '')
            .replace('{counter}', shift.counterName ?? '')}
        </span>
      </p>
    );
  }

  return (
    <div className="pb-shift-bar" data-testid="pb-shift-none">
      <Badge variant="neutral">{copy.title}</Badge>
      <span className="type-small">{copy.none}</span>
      {free.length === 0 ? (
        <span className="type-small text-muted-foreground">{copy.noCounters}</span>
      ) : (
        <form onSubmit={open} className="pb-shift-inline">
          <SelectField
            label={copy.counter}
            hideLabel
            aria-label={copy.counter}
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
            hideLabel
            aria-label={copy.float}
            placeholder={copy.float}
            inputMode="decimal"
            value={float}
            onChange={(e) => setFloat(e.target.value)}
          />
          <Button type="submit" size="sm" disabled={busy || !counterId}>
            {copy.openButton}
          </Button>
        </form>
      )}
      {error ? (
        <span role="alert" className="type-small text-destructive">
          {error}
        </span>
      ) : null}
    </div>
  );
}
