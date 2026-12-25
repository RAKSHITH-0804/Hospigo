'use client';

import { useRef, useState, type FormEvent } from 'react';
import { IpdCard } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { useFieldErrors } from '@/components/ui/field-errors';
import { staffCopy } from '@/config/staff-copy';
import { ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { HospitalDays } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

/** Each number of days: its words and where it is saved. */
const CARDS = {
  earlier: { copy: staffCopy.ipd.setup.earlier, path: 'settings/earlier-results' },
  backDates: { copy: staffCopy.ipd.setup.backDates, path: 'settings/backdate-days' },
} as const;

/**
 * A number of days that is one for the whole hospital: how far back earlier results go, or how far back an
 * admission may be dated.
 */
export function HospitalDaysCard({
  kind,
  setting,
  onSaved,
}: {
  kind: keyof typeof CARDS;
  setting: HospitalDays;
  onSaved: () => void;
}) {
  const { copy, path } = CARDS[kind];
  const range = { min: String(setting.minDays), max: String(setting.maxDays) };
  const [typed, setTyped] = useState(String(setting.days));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const fields = useFieldErrors();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    setSaved(false);
    const days = /^\d+$/.test(typed.trim()) ? Number(typed) : null;
    if (days === null || days < setting.minDays || days > setting.maxDays) {
      const line = fill(copy.invalid, range);
      setError(line);
      fields.show({ days: line });
      return;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    fields.show({});
    const result = await ipdSend('PUT', path, { days });
    busy.current = false;
    setSaving(false);
    if (result.ok) {
      setSaved(true);
      onSaved();
    } else {
      setError(ipdErrorMessage(result));
    }
  }

  return (
    <IpdCard title={copy.title} hint={fill(copy.hint, range)}>
      {setting.canEdit ? (
        <form ref={fields.box} className="section-stack" noValidate onSubmit={save}>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {saved ? <Alert tone="success">{staffCopy.ipd.setup.saved}</Alert> : null}
          <InputField
            label={copy.days}
            inputMode="numeric"
            disabled={saving}
            value={typed}
            error={fields.errors.days}
            onChange={(e) => {
              fields.clear('days');
              setSaved(false);
              setTyped(e.target.value);
            }}
          />
          <div>
            <Button type="submit" disabled={saving} className="touch-target">
              {saving ? staffCopy.ipd.setup.saving : copy.save}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p className="type-label-strong">{fill(copy.current, { days: String(setting.days) })}</p>
          <p className="type-small text-muted-foreground">{copy.everyBranchOnly}</p>
        </>
      )}
    </IpdCard>
  );
}
