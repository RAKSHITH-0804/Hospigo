'use client';

import { CardHeading } from '@/components/settings/page-title';
import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { FormActions } from '@/components/ui/form-blocks';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { staffCopy } from '@/config/staff-copy';
import { billingSend } from '@/lib/pharmacy/billing-api';
import { billingErrorMessage } from '@/lib/pharmacy/billing-errors';
import type { BusinessProfile, ProfileAnswer } from '@/lib/pharmacy/billing-types';

const copy = staffCopy.pharmacy.billing.settings;

type Form = {
  legalName: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  email: string;
  gstin: string;
  footerText: string;
  billNumberFormat: string;
  creditNoteNumberFormat: string;
  receiptNumberFormat: string;
};

const EMPTY: Form = {
  legalName: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  pincode: '',
  phone: '',
  email: '',
  gstin: '',
  footerText: '',
  billNumberFormat: 'PB/{FY}/{SEQ}',
  creditNoteNumberFormat: 'CN/{FY}/{SEQ}',
  receiptNumberFormat: 'PR/{FY}/{SEQ}',
};

const formOf = (p: BusinessProfile | null): Form =>
  p
    ? {
        legalName: p.legalName,
        addressLine1: p.addressLine1,
        addressLine2: p.addressLine2 ?? '',
        city: p.city ?? '',
        state: p.state ?? '',
        pincode: p.pincode ?? '',
        phone: p.phone ?? '',
        email: p.email ?? '',
        gstin: p.gstin ?? '',
        footerText: p.footerText ?? '',
        billNumberFormat: p.billNumberFormat,
        creditNoteNumberFormat: p.creditNoteNumberFormat,
        receiptNumberFormat: p.receiptNumberFormat,
      }
    : EMPTY;

const blankToNull = (v: string) => (v.trim() === '' ? null : v.trim());

/** The business profile of this branch or the hospital default, with the number formats and a live preview. */
export function BillingProfilePanel({
  initial,
  activeBranchId,
  onProfile,
  part = 'all',
}: {
  initial: ProfileAnswer;
  activeBranchId: string;
  /** Tells the licence panel which profile is on screen. */
  onProfile?: (profile: BusinessProfile | null) => void;
  /**
   * Settings > Pharmacy shows the profile in two pages that save the same record: 'profile' (name, address, GST,
   * footer) and 'numbering' (the bill, credit note and receipt number formats). 'all' is the whole form.
   */
  part?: 'all' | 'profile' | 'numbering';
}) {
  const [answer, setAnswer] = useState(initial);
  const [scope, setScope] = useState<'branch' | 'hospital'>(
    initial.branch ? 'branch' : initial.hospitalDefault ? 'hospital' : 'branch',
  );
  const current = scope === 'branch' ? answer.branch : answer.hospitalDefault;
  const [form, setForm] = useState<Form>(formOf(current));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [field, setField] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState<{
    bill: string | null;
    creditNote: string | null;
    receipt: string | null;
  } | null>(null);

  function pick(next: 'branch' | 'hospital') {
    setScope(next);
    const profile = next === 'branch' ? answer.branch : answer.hospitalDefault;
    setForm(formOf(profile));
    setError(null);
    setSaved(false);
    setPreview(null);
    onProfile?.(profile);
  }
  const set = (key: keyof Form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setSaved(false);
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setField(null);
    const res = await billingSend<BusinessProfile>('PUT', 'profile', {
      branchId: scope === 'branch' ? activeBranchId : null,
      legalName: form.legalName,
      addressLine1: form.addressLine1,
      addressLine2: blankToNull(form.addressLine2),
      city: blankToNull(form.city),
      state: blankToNull(form.state),
      pincode: blankToNull(form.pincode),
      phone: blankToNull(form.phone),
      email: blankToNull(form.email),
      gstin: blankToNull(form.gstin),
      footerText: blankToNull(form.footerText),
      billNumberFormat: form.billNumberFormat,
      creditNoteNumberFormat: form.creditNoteNumberFormat,
      receiptNumberFormat: form.receiptNumberFormat,
    });
    setBusy(false);
    if (!res.ok) {
      setError(billingErrorMessage(res));
      setField(res.field ?? null);
      return;
    }
    const next: ProfileAnswer = {
      ...answer,
      [scope === 'branch' ? 'branch' : 'hospitalDefault']: res.data,
      effectiveProfileId:
        scope === 'branch'
          ? res.data.id
          : answer.branch?.active
            ? answer.effectiveProfileId
            : res.data.id,
    };
    setAnswer(next);
    setSaved(true);
    onProfile?.(res.data);
  }

  async function showExamples() {
    setError(null);
    const res = await billingSend<{
      bill: string | null;
      creditNote: string | null;
      receipt: string | null;
    }>('POST', 'profile/number-preview', {
      billNumberFormat: form.billNumberFormat,
      creditNoteNumberFormat: form.creditNoteNumberFormat,
      receiptNumberFormat: form.receiptNumberFormat,
    });
    if (!res.ok) {
      setError(billingErrorMessage(res));
      setField(res.field ?? null);
      return;
    }
    setPreview(res.data);
  }

  const bad = (key: string) => (field === key ? (error ?? undefined) : undefined);

  return (
    <section className="form-card" aria-labelledby="pb-profile-title">
      <div className="flex flex-wrap items-center justify-between gap-[var(--sp-3)]">
        <CardHeading id="pb-profile-title" className="type-section-title">
          {part === 'numbering' ? copy.profile.numberingTitle : copy.profile.title}
        </CardHeading>
        <FilterTabs
          label={copy.profile.scopeLabel}
          value={scope}
          onChange={(v) => pick(v as 'branch' | 'hospital')}
          items={[
            { value: 'branch', label: copy.profile.scopeBranch },
            { value: 'hospital', label: copy.profile.scopeHospital },
          ]}
        />
      </div>
      <p className="type-small text-muted-foreground">{copy.profile.hint}</p>
      {current ? (
        <p>
          <Badge variant={answer.effectiveProfileId === current.id ? 'info' : 'neutral'}>
            {answer.effectiveProfileId === current.id
              ? copy.profile.usedHere
              : copy.profile.notUsedHere}
          </Badge>
        </p>
      ) : (
        <Alert tone="info">{copy.profile.none}</Alert>
      )}
      <form onSubmit={save} className="form-grid">
        {part !== 'numbering' ? (
          <>
            <InputField
              label={copy.profile.legalName}
              value={form.legalName}
              onChange={set('legalName')}
              required
              maxLength={120}
              error={bad('legalName')}
            />
            <InputField
              label={copy.profile.gstin}
              value={form.gstin}
              onChange={set('gstin')}
              maxLength={20}
              error={bad('gstin')}
            />
            <InputField
              label={copy.profile.addressLine1}
              value={form.addressLine1}
              onChange={set('addressLine1')}
              required
              maxLength={160}
              error={bad('addressLine1')}
            />
            <InputField
              label={copy.profile.addressLine2}
              value={form.addressLine2}
              onChange={set('addressLine2')}
              maxLength={160}
            />
            <InputField
              label={copy.profile.city}
              value={form.city}
              onChange={set('city')}
              maxLength={60}
            />
            <InputField
              label={copy.profile.state}
              value={form.state}
              onChange={set('state')}
              maxLength={60}
            />
            <InputField
              label={copy.profile.pincode}
              value={form.pincode}
              onChange={set('pincode')}
              maxLength={10}
            />
            <InputField
              label={copy.profile.phone}
              value={form.phone}
              onChange={set('phone')}
              maxLength={20}
            />
            <InputField
              label={copy.profile.email}
              value={form.email}
              onChange={set('email')}
              maxLength={120}
            />
            <InputField
              label={copy.profile.footerText}
              hint={copy.profile.footerHint}
              value={form.footerText}
              onChange={set('footerText')}
              maxLength={300}
            />
          </>
        ) : null}
        {part !== 'profile' ? (
          <>
            <InputField
              label={copy.profile.billFormat}
              hint={copy.profile.formatHint}
              value={form.billNumberFormat}
              onChange={set('billNumberFormat')}
              error={bad('billNumberFormat')}
              maxLength={40}
            />
            <InputField
              label={copy.profile.creditNoteFormat}
              value={form.creditNoteNumberFormat}
              onChange={set('creditNoteNumberFormat')}
              error={bad('creditNoteNumberFormat')}
              maxLength={40}
            />
            <InputField
              label={copy.profile.receiptFormat}
              value={form.receiptNumberFormat}
              onChange={set('receiptNumberFormat')}
              error={bad('receiptNumberFormat')}
              maxLength={40}
            />
          </>
        ) : null}
        <FormActions className="form-span">
          {part !== 'profile' ? (
            <Button type="button" variant="outline" onClick={showExamples}>
              {copy.profile.preview}
            </Button>
          ) : null}
          <Button type="button" variant="outline" disabled={busy} onClick={() => pick(scope)}>
            {staffCopy.kit.cancel}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? copy.saving : copy.profile.saveProfile}
          </Button>
        </FormActions>
      </form>
      {preview ? (
        <Alert tone="info" title={copy.profile.previewTitle}>
          <ul>
            {preview.bill ? (
              <li data-testid="pb-preview-bill">
                {copy.profile.previewBill}: {preview.bill}
              </li>
            ) : null}
            {preview.creditNote ? (
              <li>
                {copy.profile.previewCreditNote}: {preview.creditNote}
              </li>
            ) : null}
            {preview.receipt ? (
              <li>
                {copy.profile.previewReceipt}: {preview.receipt}
              </li>
            ) : null}
          </ul>
        </Alert>
      ) : null}
      {error && !field ? <Alert tone="danger">{error}</Alert> : null}
      {error &&
      field &&
      ![
        'legalName',
        'addressLine1',
        'gstin',
        'billNumberFormat',
        'creditNoteNumberFormat',
        'receiptNumberFormat',
      ].includes(field) ? (
        <Alert tone="danger">{error}</Alert>
      ) : null}
      {saved ? <Alert tone="info">{copy.saved}</Alert> : null}
    </section>
  );
}
