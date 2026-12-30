'use client';

import { CardHeading } from '@/components/settings/page-title';
import { useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormActions } from '@/components/ui/form-blocks';
import { InputField } from '@/components/ui/field';
import { staffCopy } from '@/config/staff-copy';
import { saveValidDays } from '@/lib/pharmacy/rx-client';
import { rxErrorMessage } from '@/lib/pharmacy/rx-format';
import { stockErrorMessage } from '@/lib/pharmacy/stock-errors';
import { saveStockSettings } from '@/lib/pharmacy/stock-client';

type Flash = { kind: 'ok' | 'error'; text: string } | null;

/** Settings > Pharmacy > Prescriptions: how many days a prescription stays open for the pharmacy (1 to 30). */
export function RxDaysSettings({ initial }: { initial: number | null }) {
  const copy = staffCopy.pharmacy.rx.settings;
  const [days, setDays] = useState(initial === null ? '' : String(initial));
  const [saved, setSaved] = useState(days);
  const [flash, setFlash] = useState<Flash>(null);
  const busy = useRef(false);

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = days.trim();
    const n = /^\d{1,2}$/.test(text) ? Number(text) : NaN;
    if (!Number.isInteger(n) || n < 1 || n > 30) {
      setFlash({ kind: 'error', text: copy.invalid });
      return;
    }
    if (busy.current) return;
    busy.current = true;
    const result = await saveValidDays(n);
    busy.current = false;
    if (!result.ok) {
      setFlash({ kind: 'error', text: rxErrorMessage(result) });
      return;
    }
    setDays(String(result.data.prescriptionValidDays));
    setSaved(String(result.data.prescriptionValidDays));
    setFlash({ kind: 'ok', text: copy.saved });
  }

  return (
    <section className="form-card" aria-labelledby="ps-rx-title">
      <CardHeading id="ps-rx-title" className="type-section-title">
        {staffCopy.settings.sections.pharmacyPrescriptions}
      </CardHeading>
      <form
        className="section-stack ph-day-form"
        noValidate
        aria-label={copy.title}
        onSubmit={(e) => void onSave(e)}
      >
        <InputField
          label={copy.label}
          hint={copy.hint}
          inputMode="numeric"
          value={days}
          maxLength={2}
          onChange={(event) => setDays(event.target.value)}
        />
        <FormActions footer>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setDays(saved);
              setFlash(null);
            }}
          >
            {staffCopy.kit.cancel}
          </Button>
          <Button type="submit">{copy.save}</Button>
        </FormActions>
      </form>
      {flash ? <Alert tone={flash.kind === 'ok' ? 'success' : 'danger'}>{flash.text}</Alert> : null}
    </section>
  );
}

/** Settings > Pharmacy > Stock and expiry: how many days before expiry a batch counts as expiring soon. */
export function ExpiryDaysSettings({ initial }: { initial: number | null }) {
  const copy = staffCopy.pharmacy.stock.settings;
  const [days, setDays] = useState(initial === null ? '' : String(initial));
  const [saved, setSaved] = useState(days);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<Flash>(null);

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = days.trim();
    const n = /^\d{1,4}$/.test(text) ? Number(text) : NaN;
    const min = 1;
    const max = 730;
    if (!Number.isInteger(n) || n < min || n > max) {
      setFlash({
        kind: 'error',
        text: copy.invalid.replace('{min}', String(min)).replace('{max}', String(max)),
      });
      return;
    }
    if (saving) return;
    setSaving(true);
    const result = await saveStockSettings(n);
    setSaving(false);
    if (!result.ok) {
      setFlash({ kind: 'error', text: stockErrorMessage(result) });
      return;
    }
    setDays(String(result.data.expiringSoonDays));
    setSaved(String(result.data.expiringSoonDays));
    setFlash({ kind: 'ok', text: copy.saved });
  }

  return (
    <section className="form-card" aria-labelledby="ps-stock-title">
      <CardHeading id="ps-stock-title" className="type-section-title">
        {staffCopy.settings.sections.pharmacyStock}
      </CardHeading>
      <form
        className="section-stack ph-day-form"
        noValidate
        aria-label={copy.title}
        onSubmit={(e) => void onSave(e)}
      >
        <InputField
          label={copy.label}
          hint={copy.hint}
          inputMode="numeric"
          value={days}
          maxLength={4}
          onChange={(event) => setDays(event.target.value)}
        />
        <FormActions footer>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => {
              setDays(saved);
              setFlash(null);
            }}
          >
            {staffCopy.kit.cancel}
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? copy.saving : copy.save}
          </Button>
        </FormActions>
      </form>
      {flash ? <Alert tone={flash.kind === 'ok' ? 'success' : 'danger'}>{flash.text}</Alert> : null}
    </section>
  );
}
