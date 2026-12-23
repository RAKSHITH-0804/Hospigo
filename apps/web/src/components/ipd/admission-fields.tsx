'use client';

import type { ChangeEvent, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { InputField, SelectField } from '@/components/ui/field';
import { staffCopy } from '@/config/staff-copy';
import type { IpdDoctor } from '@/lib/ipd/types';

const SOURCES = ['OPD', 'EMERGENCY', 'ROUTINE', 'REFERRAL_HOSPITAL', 'OUTSIDE_DOCTOR'] as const;

/** What is typed at admission and can be corrected later. */
export const EMPTY_DETAILS = {
  source: 'OPD',
  consultantId: '',
  reason: '',
  referredBy: '',
  mlc: false,
  insured: false,
  insurerName: '',
  policyNumber: '',
  attenderName: '',
  attenderRelation: '',
  attenderPhone: '',
  attenderAddress: '',
};

export type DetailsForm = typeof EMPTY_DETAILS;

type Props = {
  value: DetailsForm;
  onChange: (next: Partial<DetailsForm>) => void;
  disabled: boolean;
};

type TextKey = {
  [K in keyof DetailsForm]: DetailsForm[K] extends string ? K : never;
}[keyof DetailsForm];

const typed =
  (onChange: Props['onChange'], field: TextKey) =>
  (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    onChange({ [field]: event.target.value });

export function AdmissionFields({
  value,
  onChange,
  disabled,
  doctors,
  children,
}: Props & { doctors: IpdDoctor[]; children?: ReactNode }) {
  const copy = staffCopy.ipd.admit;
  return (
    <>
      <div className="stack-tight">
        <span className="type-small text-muted-foreground">{copy.source}</span>
        <div role="group" aria-label={copy.source} className="chip-row">
          {SOURCES.map((s) => (
            <Button
              key={s}
              type="button"
              size="sm"
              variant={value.source === s ? 'default' : 'outline'}
              aria-pressed={value.source === s}
              disabled={disabled}
              onClick={() => onChange({ source: s })}
            >
              {staffCopy.ipd.sources[s]}
            </Button>
          ))}
        </div>
      </div>
      <fieldset disabled={disabled} className="form-grid">
        <SelectField
          label={copy.consultant}
          value={value.consultantId}
          onChange={typed(onChange, 'consultantId')}
          hint={doctors.length === 0 ? copy.noDoctors : undefined}
        >
          <option value="">{copy.chooseDoctor}</option>
          {doctors.map((d) => (
            <option key={d.id} value={d.id}>
              {d.department ? `${d.name} · ${d.department}` : d.name}
            </option>
          ))}
        </SelectField>
        {children}
        <InputField
          label={copy.reason}
          value={value.reason}
          maxLength={500}
          onChange={typed(onChange, 'reason')}
        />
        <InputField
          label={copy.referredBy}
          value={value.referredBy}
          onChange={typed(onChange, 'referredBy')}
        />
      </fieldset>
      <div className="cluster">
        <Checkbox
          label={copy.mlc}
          checked={value.mlc}
          disabled={disabled}
          onChange={(e) => onChange({ mlc: e.target.checked })}
        />
        <Checkbox
          label={copy.insured}
          checked={value.insured}
          disabled={disabled}
          onChange={(e) => onChange({ insured: e.target.checked })}
        />
      </div>
      {value.insured ? (
        <fieldset disabled={disabled} className="form-grid">
          <InputField
            label={copy.insurer}
            value={value.insurerName}
            onChange={typed(onChange, 'insurerName')}
          />
          <InputField
            label={copy.policy}
            value={value.policyNumber}
            onChange={typed(onChange, 'policyNumber')}
          />
        </fieldset>
      ) : null}
    </>
  );
}

export function AttenderFields({ value, onChange, disabled }: Props) {
  const copy = staffCopy.ipd.admit;
  return (
    <fieldset disabled={disabled} className="form-grid">
      <InputField
        label={copy.attenderName}
        value={value.attenderName}
        onChange={typed(onChange, 'attenderName')}
      />
      <InputField
        label={copy.relation}
        value={value.attenderRelation}
        onChange={typed(onChange, 'attenderRelation')}
      />
      <InputField
        label={copy.phone}
        inputMode="tel"
        value={value.attenderPhone}
        onChange={typed(onChange, 'attenderPhone')}
      />
      <InputField
        label={copy.address}
        value={value.attenderAddress}
        onChange={typed(onChange, 'attenderAddress')}
      />
    </fieldset>
  );
}
