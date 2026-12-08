'use client';

import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputField, SelectField } from '@/components/ui/field';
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
  const [shift, setShift] = useState(initial.requireOpenShift);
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
    if (shift !== saved.requireOpenShift) body.requireOpenShift = shift;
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
  const bad = (key: string) => (field === key ? (error ?? undefined) : undefined);

  return (
    <section className="section-stack" aria-labelledby="pb-rules-title">
      <h2 id="pb-rules-title" className="type-section-title">
        {copy.title}
      </h2>
      <p className="type-small text-muted-foreground">{copy.hint}</p>
      <form
        onSubmit={submit}
        className="grid gap-[var(--sp-3)] [grid-template-columns:repeat(auto-fit,minmax(16rem,1fr))]"
      >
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
        <div className="flex flex-col gap-[var(--sp-2)]">
          <span className="type-label">{copy.gstOnDiscount}</span>
          <Switch checked={gstAfter} onChange={touch(setGstAfter)} label={copy.gstOnDiscount} />
          <span className="type-small text-muted-foreground">{copy.gstOnDiscountHint}</span>
        </div>
        <div className="flex flex-col gap-[var(--sp-2)]">
          <span className="type-label">{copy.stacking}</span>
          <Switch checked={stacking} onChange={touch(setStacking)} label={copy.stacking} />
        </div>
        <div className="flex flex-col gap-[var(--sp-2)]">
          <span className="type-label">{copy.returnApproval}</span>
          <Switch checked={approval} onChange={touch(setApproval)} label={copy.returnApproval} />
          <span className="type-small text-muted-foreground">{copy.returnApprovalHint}</span>
        </div>
        <div className="flex flex-col gap-[var(--sp-2)]">
          <span className="type-label">{copy.requireShift}</span>
          <Switch checked={shift} onChange={touch(setShift)} label={copy.requireShift} />
          <span className="type-small text-muted-foreground">{copy.requireShiftHint}</span>
        </div>
        <div className="flex items-end">
          <Button type="submit" disabled={busy}>
            {busy ? saving.saving : copy.saveRules}
          </Button>
        </div>
      </form>
      {error && (field === 'form' || field === null) ? <Alert tone="danger">{error}</Alert> : null}
      {done ? <Alert tone="info">{saving.saved}</Alert> : null}
    </section>
  );
}
