'use client';

import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { staffCopy } from '@/config/staff-copy';
import { billingSend } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import type { CounterRow } from '@/lib/pharmacy/billing-types';

const copy = staffCopy.pharmacy.billing.settings.counters;

/** The counters of this branch: add, rename, switch off or on. */
export function BillingCountersPanel({ initial }: { initial: CounterRow[] }) {
  const [items, setItems] = useState(initial);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const res = await billingSend<{ id: string; name: string; active: boolean }>(
      'POST',
      'counters',
      { name },
    );
    if (!res.ok) {
      setError(billingErrorMessage(res));
      return;
    }
    setItems((list) =>
      [
        ...list,
        { id: res.data.id, name: res.data.name, active: res.data.active, busy: false },
      ].sort((a, b) => a.name.localeCompare(b.name)),
    );
    setName('');
  }

  async function patch(row: CounterRow, body: { name?: string; active?: boolean }) {
    setError(null);
    const res = await billingSend<{ id: string; name: string; active: boolean }>(
      'PATCH',
      `counters/${row.id}`,
      body,
    );
    if (!res.ok) {
      setError(billingErrorMessage(res));
      return;
    }
    setItems((list) =>
      list.map((c) =>
        c.id === row.id ? { ...c, name: res.data.name, active: res.data.active } : c,
      ),
    );
    setEditing(null);
  }

  return (
    <section className="section-stack" aria-labelledby="pb-counters-title">
      <h2 id="pb-counters-title" className="type-section-title">
        {copy.title}
      </h2>
      <p className="type-small text-muted-foreground">{copy.hint}</p>
      {items.length === 0 ? (
        <p className="type-small text-muted-foreground">{copy.empty}</p>
      ) : (
        <ul className="flex flex-col gap-[var(--sp-2)]" aria-label={copy.title}>
          {items.map((c) => (
            <li
              key={c.id}
              className="flex flex-wrap items-center gap-[var(--sp-3)]"
              data-testid="pb-counter"
            >
              {editing === c.id ? (
                <>
                  <InputField
                    label={copy.name}
                    hideLabel
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={40}
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => patch(c, { name: draft })}
                    disabled={draft.trim() === ''}
                  >
                    {staffCopy.pharmacy.billing.settings.save}
                  </Button>
                </>
              ) : (
                <>
                  <span className="font-medium">{c.name}</span>
                  <Badge variant={!c.active ? 'neutral' : c.busy ? 'navy' : 'info'}>
                    {!c.active ? copy.off : c.busy ? copy.busy : copy.free}
                  </Badge>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditing(c.id);
                      setDraft(c.name);
                    }}
                  >
                    {copy.rename}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => patch(c, { active: !c.active })}
                  >
                    {c.active ? copy.switchOff : copy.switchOn}
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex flex-wrap items-end gap-[var(--sp-3)]">
        <InputField
          label={copy.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
        />
        <Button type="submit" disabled={name.trim() === ''}>
          {copy.add}
        </Button>
      </form>
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </section>
  );
}
