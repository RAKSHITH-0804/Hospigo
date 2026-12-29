'use client';

import { CardHeading } from '@/components/settings/page-title';
import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputField, SelectField } from '@/components/ui/field';
import { CheckField, FormActions } from '@/components/ui/form-blocks';
import { Switch } from '@/components/ui/switch';
import { staffCopy } from '@/config/staff-copy';
import { billingSend } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import { inputOfPaise, paiseOfInput } from '@/lib/pharmacy/billing-format';
import type { BillingSettings } from '@/lib/pharmacy/billing-types';

const copy = staffCopy.pharmacy.billing.settings.rules;
const saving = staffCopy.pharmacy.billing.settings;

/** The billing rules of the hospital (rounding, GST on a discount, paper, limits, switches). Only the changed fields are sent. */
export function BillingRulesPanel({ initial }: { initial: BillingSettings }) {
  const [saved, setSaved] = useState(initial);
  const [roundingMode, setRounding] = useState(initial.roundingMode);
  const [paper, setPaper] = useState(initial.printPaperDefault);
  const [chars, setChars] = useState(String(initial.textCharsPerLine));
  const [stop, setStop] = useState(String(initial.defaultExpiryStopMonths));
  const [limit, setLimit] = useState(
    initial.creditLimitDefaultPaise === null ? '' : inputOfPaise(initial.creditLimitDefaultPaise),
  );
  const [days, setDays] = useState(
    initial.returnMaxDays === null ? '' : String(initial.returnMaxDays),
  );
  const [gstAfter, setGstAfter] = useState(initial.gstOnDiscountedPrice);
  const [stacking, setStacking] = useState(initial.allowOfferStacking);
  const [approval, setApproval] = useState(initial.returnNeedsApproval);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [field, setField] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setField(null);
    const body: Partial<BillingSettings> = {};
    if (roundingMode !== saved.roundingMode) body.roundingMode = roundingMode;
    if (paper !== saved.printPaperDefault) body.printPaperDefault = paper;
    if (Number(chars) !== saved.textCharsPerLine) body.textCharsPerLine = Number(chars);
    if (Number(stop) !== saved.defaultExpiryStopMonths) body.defaultExpiryStopMonths = Number(stop);
    const limitPaise = limit.trim() === '' ? null : paiseOfInput(limit);
    if (limit.trim() !== '' && limitPaise === null) {
      setError(staffCopy.pharmacy.billing.errors.reasons.MONEY_INVALID ?? '');
      setField('creditLimitDefaultPaise');
      return;
    }
    if (limitPaise !== saved.creditLimitDefaultPaise) body.creditLimitDefaultPaise = limitPaise;
    const daysValue = days.trim() === '' ? null : Number(days);
    if (daysValue !== saved.returnMaxDays) body.returnMaxDays = daysValue;
    if (gstAfter !== saved.gstOnDiscountedPrice) body.gstOnDiscountedPrice = gstAfter;
    if (stacking !== saved.allowOfferStacking) body.allowOfferStacking = stacking;
    if (approval !== saved.returnNeedsApproval) body.returnNeedsApproval = approval;
    if (Object.keys(body).length === 0) {
      setDone(true);
      return;
    }
    setBusy(true);
    const res = await billingSend<BillingSettings>('PUT', 'billing-settings', body);
    setBusy(false);
    if (!res.ok) {
      setError(billingErrorMessage(res));
      setField(res.field ?? 'form');
      return;
    }
    setSaved(res.data);
    setDone(true);
  }
  const touch =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setDone(false);
    };
  function reset() {
    setRounding(saved.roundingMode);
    setPaper(saved.printPaperDefault);
    setChars(String(saved.textCharsPerLine));
    setStop(String(saved.defaultExpiryStopMonths));
    setLimit(
      saved.creditLimitDefaultPaise === null ? '' : inputOfPaise(saved.creditLimitDefaultPaise),
    );
    setDays(saved.returnMaxDays === null ? '' : String(saved.returnMaxDays));
    setGstAfter(saved.gstOnDiscountedPrice);
    setStacking(saved.allowOfferStacking);
    setApproval(saved.returnNeedsApproval);
    setError(null);
    setField(null);
    setDone(false);
  }
  const bad = (key: string) => (field === key ? (error ?? undefined) : undefined);

  return (
    <section className="form-card" aria-labelledby="pb-rules-title">
      <CardHeading id="pb-rules-title" className="type-section-title">
        {copy.title}
      </CardHeading>
      <p className="type-small text-muted-foreground">{copy.hint}</p>
      <form onSubmit={submit} className="form-grid">
        <SelectField
          label={copy.rounding}
          value={roundingMode}
          onChange={(e) => touch(setRounding)(e.target.value as BillingSettings['roundingMode'])}
          error={bad('roundingMode')}
        >
          <option value="NONE">{copy.roundingNone}</option>
          <option value="NEAREST">{copy.roundingNearest}</option>
          <option value="DOWN">{copy.roundingDown}</option>
        </SelectField>
        <SelectField
          label={copy.printPaper}
          value={paper}
          onChange={(e) => touch(setPaper)(e.target.value as BillingSettings['printPaperDefault'])}
          error={bad('printPaperDefault')}
        >
          <option value="A4">{copy.paperA4}</option>
          <option value="A5">{copy.paperA5}</option>
          <option value="TEXT">{copy.paperText}</option>
        </SelectField>
        <InputField
          label={copy.textChars}
          hint={copy.textCharsHint}
          inputMode="numeric"
          value={chars}
          onChange={(e) => touch(setChars)(e.target.value)}
          error={bad('textCharsPerLine')}
        />
        <InputField
          label={copy.expiryStop}
          hint={copy.expiryStopHint}
          inputMode="numeric"
          value={stop}
          onChange={(e) => touch(setStop)(e.target.value)}
          error={bad('defaultExpiryStopMonths')}
        />
        <InputField
          label={copy.creditLimit}
          hint={copy.creditLimitHint}
          inputMode="decimal"
          value={limit}
          onChange={(e) => touch(setLimit)(e.target.value)}
          error={bad('creditLimitDefaultPaise')}
        />
        <InputField
          label={copy.returnDays}
          hint={copy.returnDaysHint}
          inputMode="numeric"
          value={days}
          onChange={(e) => touch(setDays)(e.target.value)}
          error={bad('returnMaxDays')}
        />
        <CheckField label={copy.gstOnDiscount} help={copy.gstOnDiscountHint}>
          <Switch checked={gstAfter} onChange={touch(setGstAfter)} label={copy.gstOnDiscount} />
        </CheckField>
        <CheckField label={copy.stacking}>
          <Switch checked={stacking} onChange={touch(setStacking)} label={copy.stacking} />
        </CheckField>
        <CheckField label={copy.returnApproval} help={copy.returnApprovalHint}>
          <Switch checked={approval} onChange={touch(setApproval)} label={copy.returnApproval} />
        </CheckField>
        {/* Shifts are hidden from the screens on purpose (9 Dec 2026): the "sell only inside an open shift" rule stays in the API, off by default. */}
        <FormActions className="form-span">
          <Button type="button" variant="outline" disabled={busy} onClick={reset}>
            {staffCopy.kit.cancel}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? saving.saving : copy.saveRules}
          </Button>
        </FormActions>
      </form>
      {error && (field === 'form' || field === null) ? <Alert tone="danger">{error}</Alert> : null}
      {done ? <Alert tone="info">{saving.saved}</Alert> : null}
    </section>
  );
}
