'use client';

import { useEffect, useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FieldError, SelectField } from '@/components/ui/field';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { bedName } from '@/lib/ipd/beds';
import { loadRooms } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { Rooms, WardGender } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

/** A male only or female only ward takes only that sex (the API checks it again). */
function accepts(gender: WardGender, patient: string | null | undefined): boolean {
  if (gender === 'ANYONE') return true;
  const form = staffCopy.patients.form;
  return patient === (gender === 'MALE_ONLY' ? form.genderMaleValue : form.genderFemaleValue);
}

/** `ratePaise`: null when the category has no rate, undefined when the rates are not known (yet). */
export type ChosenBed = { category: string; bed: string; ratePaise: number | null | undefined };

/** "₹2,000.00 per day", or that no rate is set. */
export function rateText(paise: number | null | undefined): string {
  const copy = staffCopy.ipd.picker;
  return paise === null || paise === undefined
    ? copy.noRate
    : fill(copy.perDay, { rate: formatPaise(paise) });
}

/** Room category cards with their free beds, then the free beds of the chosen category. */
export function BedPicker({
  gender,
  value,
  onChange,
  onChosen,
  reloadKey = 0,
  variant = 'cards',
  rates,
  error: missing,
}: {
  /** The patient's sex code (null: not recorded); undefined while no patient is chosen. */
  gender: string | null | undefined;
  value: string;
  onChange: (bedId: string) => void;
  /** Told the names of the chosen bed (for a summary beside the form). */
  onChosen?: (chosen: ChosenBed | null) => void;
  /** Change it to read the free beds again (after a refusal). */
  reloadKey?: number;
  /** Two drop-downs instead of cards and chips (a small window). */
  variant?: 'cards' | 'select';
  /** Today's rate by category id, where rates are shown (New admission and Transfer). */
  rates?: ReadonlyMap<string, number | null>;
  /** The short line when a form was stopped because of the bed. */
  error?: string;
}) {
  const copy = staffCopy.ipd.picker;
  const [board, setBoard] = useState<Rooms | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState('');
  const errorId = useId();

  useEffect(() => {
    let alive = true;
    void loadRooms().then((result) => {
      if (!alive) return;
      if (result.ok) {
        setBoard(result.data);
        setError(null);
      } else {
        setError(ipdErrorMessage(result));
      }
    });
    return () => {
      alive = false;
    };
  }, [reloadKey]);

  // a chosen bed that was taken meanwhile (or no longer suits) is no longer chosen
  useEffect(() => {
    if (!board || !value) return;
    const still = board.wards.some(
      (w) =>
        accepts(w.gender, gender) && w.beds.some((b) => b.id === value && b.status === 'AVAILABLE'),
    );
    if (!still) onChange('');
  }, [board, value, gender, onChange]);

  const free = (board?.wards ?? [])
    .filter((w) => accepts(w.gender, gender))
    .map((w) => ({ ward: w, beds: w.beds.filter((b) => b.status === 'AVAILABLE') }));
  const chosen = free
    .flatMap((f) => f.beds.map((b) => ({ ward: f.ward, bed: b })))
    .find((x) => x.bed.id === value);
  const chosenBed = chosen
    ? bedName(chosen.ward.name, chosen.bed.bedNo, chosen.ward.beds.length)
    : '';
  const chosenCategory = chosen
    ? (board?.categories.find((c) => c.id === chosen.ward.categoryId)?.name ?? '')
    : '';

  const chosenRate = chosen && rates ? (rates.get(chosen.ward.categoryId) ?? null) : undefined;
  useEffect(() => {
    onChosen?.(
      chosenBed ? { category: chosenCategory, bed: chosenBed, ratePaise: chosenRate } : null,
    );
  }, [chosenBed, chosenCategory, chosenRate, onChosen]);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!board) return <p className="type-label">{staffCopy.kit.loading}</p>;
  if (board.wards.length === 0) return <p className="type-label">{copy.empty}</p>;
  if (gender === undefined) return <p className="type-label">{copy.choosePatient}</p>;

  const categories = board.categories.filter((c) => board.wards.some((w) => w.categoryId === c.id));
  const countOf = (id: string) =>
    free.filter((f) => f.ward.categoryId === id).reduce((n, f) => n + f.beds.length, 0);
  const shown = free.filter((f) => f.ward.categoryId === category && f.beds.length > 0);
  const hidden = board.wards.some((w) => w.categoryId === category && !accepts(w.gender, gender));
  const beds = shown.flatMap(({ ward, beds: list }) =>
    list.map((b) => ({ id: b.id, label: bedName(ward.name, b.bedNo, ward.beds.length) })),
  );
  const sizeOf = (id: string) => {
    const wards = board.wards.filter((w) => w.categoryId === id);
    const single = wards.every((w) => w.beds.length === 1);
    return fill(single ? copy.rooms : copy.wardCount, { n: String(wards.length) });
  };

  if (variant === 'select') {
    return (
      <>
        <div className="form-grid">
          <SelectField
            label={copy.categories}
            value={category}
            error={missing && !category ? staffCopy.ipd.fieldErrors.category : undefined}
            onChange={(e) => {
              setCategory(e.target.value);
              // what the list shows is what will be sent
              onChange('');
            }}
          >
            <option value="">{copy.categories}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {`${c.name} · ${fill(copy.freeBeds, { n: String(countOf(c.id)) })}`}
              </option>
            ))}
          </SelectField>
          <SelectField
            label={copy.freeBed}
            value={value}
            error={category ? missing : undefined}
            onChange={(e) => onChange(e.target.value)}
          >
            <option value="">{copy.chooseBed}</option>
            {beds.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </SelectField>
        </div>
        {category && beds.length === 0 ? <p className="type-label">{copy.none}</p> : null}
        {hidden ? <p className="type-small text-muted-foreground">{copy.sexOnly}</p> : null}
      </>
    );
  }

  // the outline goes on the step that is still to be done: a category first, then one of its beds
  const onBeds = Boolean(category) && beds.length > 0;
  const describedBy = (here: boolean) => (missing && here ? errorId : undefined);
  const bad = (here: boolean) =>
    missing && here
      ? {
          'data-invalid': true,
          'aria-invalid': true as const,
          'aria-describedby': errorId,
        }
      : {};

  return (
    <div className="section-stack">
      <div
        role="group"
        aria-label={copy.categories}
        className="ipd-bed-grid field-invalid-group"
        {...bad(!onBeds)}
      >
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            className="ipd-bed ipd-choice"
            aria-pressed={category === c.id}
            aria-describedby={describedBy(!onBeds)}
            onClick={() => setCategory(c.id)}
          >
            <span className="type-label-strong">{c.name}</span>
            <span className="type-small text-muted-foreground">{sizeOf(c.id)}</span>
            {rates ? <span className="type-small">{rateText(rates.get(c.id))}</span> : null}
            <span
              className={
                countOf(c.id) > 0 ? 'type-small ipd-free' : 'type-small text-muted-foreground'
              }
            >
              {fill(copy.freeBeds, { n: String(countOf(c.id)) })}
            </span>
          </button>
        ))}
      </div>
      {category ? (
        beds.length === 0 ? (
          <p className="type-label">{copy.none}</p>
        ) : (
          <div className="stack-tight">
            <p className="type-small text-muted-foreground">
              {fill(copy.freeIn, {
                name: board.categories.find((c) => c.id === category)?.name ?? '',
              })}
            </p>
            <div
              role="group"
              aria-label={copy.wards}
              className="bed-ward-list field-invalid-group"
              {...bad(true)}
            >
              {shown.map(({ ward, beds: list }) => (
                <div key={ward.id} className="stack-tight">
                  <span className="type-label">{ward.name}</span>
                  <div className="bed-chips">
                    {list.map((b) => (
                      <Button
                        key={b.id}
                        type="button"
                        size="sm"
                        variant={value === b.id ? 'default' : 'outline'}
                        className="bed-chip"
                        aria-label={bedName(ward.name, b.bedNo, ward.beds.length)}
                        aria-pressed={value === b.id}
                        aria-describedby={describedBy(true)}
                        onClick={() => onChange(b.id)}
                      >
                        {b.bedNo}
                      </Button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      ) : null}
      {missing ? <FieldError id={errorId}>{missing}</FieldError> : null}
      {hidden ? <p className="type-small text-muted-foreground">{copy.sexOnly}</p> : null}
      {chosen ? (
        <p className="type-label" role="status">
          {fill(copy.chosen, { bed: chosenBed })}
        </p>
      ) : null}
    </div>
  );
}
