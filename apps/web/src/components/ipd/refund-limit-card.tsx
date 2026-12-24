'use client';

import { useRef, useState, type FormEvent } from 'react';
import { IpdCard } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { useFieldErrors } from '@/components/ui/field-errors';
import { formatPaise, paiseToRupeesText, parseRupeesToPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { IpdSetup } from '@/lib/ipd/types';

/**
 * The most an Admin may refund alone, in its own box with its own Save: a blank box of the amounts form must
 * never remove it. The Super Admin edits it; an Admin reads it.
 */
export function RefundLimitCard({
  limit,
  onSaved,
}: {
  limit: NonNullable<IpdSetup['refundAloneLimit']>;
  onSaved: () => void;
}) {
  const copy = staffCopy.ipd.setup.refundLimit;
  const [typed, setTyped] = useState(
    limit.limitPaise === null ? '' : paiseToRupeesText(limit.limitPaise),
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const fields = useFieldErrors();
  const current =
    limit.limitPaise === null
      ? copy.none
      : limit.limitPaise === 0
        ? copy.never
        : formatPaise(limit.limitPaise);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    setSaved(false);
    // an empty box is "no limit": it is sent as such, never left out
    const limitPaise = typed.trim() ? parseRupeesToPaise(typed) : null;
    if (typed.trim() && limitPaise === null) {
      setError(staffCopy.ipd.setup.amounts.invalid);
      fields.show({ limit: staffCopy.ipd.fieldErrors.amountInvalid });
      return;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    fields.show({});
    const result = await ipdSend('PUT', 'settings/refund-limit', { limitPaise });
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
    <IpdCard title={copy.title} hint={copy.hint}>
      {limit.canEdit ? (
        <form ref={fields.box} className="section-stack" noValidate onSubmit={save}>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {saved ? <Alert tone="success">{staffCopy.ipd.setup.saved}</Alert> : null}
          <InputField
            label={copy.amount}
            inputMode="decimal"
            disabled={saving}
            placeholder={copy.none}
            value={typed}
            error={fields.errors.limit}
            onChange={(e) => {
              fields.clear('limit');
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
          <p className="type-label-strong">{current}</p>
          <p className="type-small text-muted-foreground">{copy.superOnly}</p>
        </>
      )}
    </IpdCard>
  );
}
