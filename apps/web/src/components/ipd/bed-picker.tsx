'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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

/** Room category cards with their free beds, then the free beds of the chosen category. */
export function BedPicker({
  gender,
  value,
  onChange,
  reloadKey = 0,
}: {
  /** The patient's sex code (null: not recorded); undefined while no patient is chosen. */
  gender: string | null | undefined;
  value: string;
  onChange: (bedId: string) => void;
  /** Change it to read the free beds again (after a refusal). */
  reloadKey?: number;
}) {
  const copy = staffCopy.ipd.picker;
  const [board, setBoard] = useState<Rooms | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState('');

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

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!board) return <p className="type-label">{staffCopy.kit.loading}</p>;
  if (board.wards.length === 0) return <p className="type-label">{copy.empty}</p>;
  if (gender === undefined) return <p className="type-label">{copy.choosePatient}</p>;

  const free = board.wards
    .filter((w) => accepts(w.gender, gender))
    .map((w) => ({ ward: w, beds: w.beds.filter((b) => b.status === 'AVAILABLE') }));
  const countOf = (id: string) =>
    free.filter((f) => f.ward.categoryId === id).reduce((n, f) => n + f.beds.length, 0);
  const shown = free.filter((f) => f.ward.categoryId === category && f.beds.length > 0);
  const hidden = board.wards.some((w) => w.categoryId === category && !accepts(w.gender, gender));
  const chosen = free
    .flatMap((f) => f.beds.map((b) => ({ ward: f.ward, bed: b })))
    .find((x) => x.bed.id === value);

  return (
    <div className="section-stack">
      <div role="group" aria-label={copy.categories} className="ipd-bed-grid">
        {board.categories.map((c) => (
          <button
            key={c.id}
            type="button"
            className="ipd-bed ipd-choice"
            aria-pressed={category === c.id}
            onClick={() => setCategory(c.id)}
          >
            <span className="type-label-strong">{c.name}</span>
            <span className="type-small text-muted-foreground">
              {fill(copy.freeBeds, { n: String(countOf(c.id)) })}
            </span>
          </button>
        ))}
      </div>
      {category ? (
        shown.length === 0 ? (
          <p className="type-label">{copy.none}</p>
        ) : (
          <div role="group" aria-label={copy.wards} className="cluster">
            {shown.flatMap(({ ward, beds }) =>
              beds.map((b) => (
                <Button
                  key={b.id}
                  type="button"
                  size="sm"
                  variant={value === b.id ? 'default' : 'outline'}
                  aria-pressed={value === b.id}
                  onClick={() => onChange(b.id)}
                >
                  {bedName(ward.name, b.bedNo, ward.beds.length)}
                </Button>
              )),
            )}
          </div>
        )
      ) : null}
      {hidden ? <p className="type-small text-muted-foreground">{copy.sexOnly}</p> : null}
      {chosen ? (
        <p className="type-label" role="status">
          {fill(copy.chosen, {
            bed: bedName(chosen.ward.name, chosen.bed.bedNo, chosen.ward.beds.length),
          })}
        </p>
      ) : null}
    </div>
  );
}
