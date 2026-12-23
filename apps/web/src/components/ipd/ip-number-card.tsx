'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { IpdCard } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import { changeNumberSeries } from '@/lib/masters/client';
import { masterErrorMessage } from '@/lib/masters/errors';
import type { SeriesReset, SeriesRow } from '@/lib/masters/types';
import { fill } from '@/lib/opd/clinical-format';

const RESETS: readonly SeriesReset[] = ['CALENDAR_YEAR', 'FINANCIAL_YEAR', 'NEVER'];

/**
 * When the IP numbers start again, beside the rest of the Inpatient set-up. It is the same choice, sent to the
 * same call, as on the number series screen (which also sets the start number).
 */
export function IpNumberCard({ initial, href }: { initial: SeriesRow | null; href: string }) {
  const copy = staffCopy.ipd.setup.ipNumber;
  const [row, setRow] = useState(initial);
  const [choice, setChoice] = useState<SeriesReset | null>(initial?.resetRule ?? null);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);

  async function save() {
    if (busy.current || !row || !choice) return;
    busy.current = true;
    setSaving(true);
    setMessage(null);
    const result = await changeNumberSeries(row.series, { resetRule: choice });
    busy.current = false;
    setSaving(false);
    if (result.ok) {
      setRow(result.data);
      setChoice(result.data.resetRule);
      setMessage({ tone: 'success', text: staffCopy.masters.numberSeries.ipSaved });
    } else {
      setMessage({ tone: 'danger', text: masterErrorMessage(result) });
    }
  }

  return (
    <IpdCard title={copy.title}>
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      {row?.configured ? (
        <>
          <p className="type-small text-muted-foreground">{fill(copy.next, { next: row.next })}</p>
          <p className="type-small text-muted-foreground">{copy.wholeHospital}</p>
          <div role="group" aria-label={copy.restart} className="stack-tight">
            <span className="type-small text-muted-foreground">{copy.restart}</span>
            {RESETS.map((rule) => (
              <Button
                key={rule}
                type="button"
                variant={choice === rule ? 'default' : 'outline'}
                aria-pressed={choice === rule}
                disabled={row.locked || saving}
                onClick={() => setChoice(rule)}
              >
                {copy.options[rule]}
              </Button>
            ))}
          </div>
          {choice !== row.resetRule ? (
            <Button type="button" disabled={saving} onClick={() => void save()}>
              {copy.save}
            </Button>
          ) : null}
          <p className="type-small text-muted-foreground">
            {row.locked ? copy.locked : copy.lockHint}
          </p>
        </>
      ) : (
        <p className="type-small">{staffCopy.masters.numberSeries.notConfigured}</p>
      )}
      <Link href={href} className="type-small underline">
        {staffCopy.ipd.setup.ipNumberLink}
      </Link>
    </IpdCard>
  );
}
