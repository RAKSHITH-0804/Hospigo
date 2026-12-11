'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { staffCopy } from '@/config/staff-copy';
import { billingSend } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import type { BusinessProfile, Licence } from '@/lib/pharmacy/billing-types';

const copy = staffCopy.pharmacy.billing.settings.licences;

/** The drug licences of the profile on screen: add one, switch one off or on (never deleted). */
export function BillingLicencesPanel({ profile }: { profile: BusinessProfile | null }) {
  const [items, setItems] = useState<Licence[]>(profile?.licences ?? []);
  const [label, setLabel] = useState('');
  const [number, setNumber] = useState('');
  const [validTo, setValidTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setItems(profile?.licences ?? []);
    setError(null);
  }, [profile]);

  if (!profile) {
    return (
      <section className="section-stack" aria-labelledby="pb-licences-title">
        <h2 id="pb-licences-title" className="type-section-title">
          {copy.title}
        </h2>
        <p className="type-small text-muted-foreground">{copy.needProfile}</p>
      </section>
    );
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const res = await billingSend<{ id: string }>('POST', `profile/${profile!.id}/licences`, {
      label,
      number,
      validTo: validTo === '' ? null : validTo,
    });
    setBusy(false);
    if (!res.ok) {
      setError(billingErrorMessage(res));
      return;
    }
    setItems((list) => [
      ...list,
      {
        id: res.data.id,
        label: label.trim(),
        number: number.trim(),
        validFrom: null,
        validTo: validTo || null,
        active: true,
      },
    ]);
    setLabel('');
    setNumber('');
    setValidTo('');
  }

  async function toggle(row: Licence) {
    setError(null);
    const res = await billingSend<{ id: string }>('PATCH', `profile/licences/${row.id}`, {
      active: !row.active,
    });
    if (!res.ok) {
      setError(billingErrorMessage(res));
      return;
    }
    setItems((list) => list.map((l) => (l.id === row.id ? { ...l, active: !l.active } : l)));
  }

  return (
    <section className="section-stack" aria-labelledby="pb-licences-title">
      <h2 id="pb-licences-title" className="type-section-title">
        {copy.title}
      </h2>
      <p className="type-small text-muted-foreground">{copy.hint}</p>
      {items.length === 0 ? (
        <p className="type-small text-muted-foreground">{copy.empty}</p>
      ) : (
        <ul className="flex flex-col gap-[var(--sp-2)]" aria-label={copy.title}>
          {items.map((l) => (
            <li
              key={l.id}
              className="flex flex-wrap items-center gap-[var(--sp-3)]"
              data-testid="pb-licence"
            >
              <span className="font-medium">
                {l.label} {l.number}
              </span>
              {l.validTo ? (
                <span className="type-small text-muted-foreground">{l.validTo}</span>
              ) : null}
              <Badge variant={l.active ? 'navy' : 'neutral'}>
                {l.active ? copy.active : copy.off}
              </Badge>
              <Button type="button" variant="outline" size="sm" onClick={() => toggle(l)}>
                {l.active ? copy.switchOff : copy.switchOn}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={add}
        className="grid gap-[var(--sp-3)] [grid-template-columns:repeat(auto-fit,minmax(12rem,1fr))]"
      >
        <InputField
          label={copy.label}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          required
          maxLength={40}
        />
        <InputField
          label={copy.number}
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          required
          maxLength={60}
        />
        <InputField
          label={copy.validTo}
          type="date"
          value={validTo}
          onChange={(e) => setValidTo(e.target.value)}
        />
        <div className="flex items-end">
          <Button type="submit" disabled={busy || label.trim() === '' || number.trim() === ''}>
            {copy.add}
          </Button>
        </div>
      </form>
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </section>
  );
}
