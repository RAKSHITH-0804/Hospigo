'use client';

import { useEffect, useState } from 'react';
import { InputField, SelectField } from '@/components/ui/field';
import type { FieldErrors } from '@/components/ui/field-errors';
import { formatPaise, parseRupeesToPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { loadDepositOptions } from '@/lib/ipd/client';
import type { FieldMap } from '@/lib/ipd/errors';
import type { DepositMode, DepositOptions } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

/** What is typed in the deposit box. */
export type DepositDraft = { amount: string; mode: string; reference: string };
export const NO_DEPOSIT: DepositDraft = { amount: '', mode: '', reference: '' };

/** The payment modes and suggested amounts, read once for someone who may take a deposit. */
export function useDepositOptions(enabled: boolean) {
  const [options, setOptions] = useState<DepositOptions | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void loadDepositOptions().then((result) => {
      if (!alive) return;
      if (result.ok) setOptions(result.data);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return { options, failed };
}

/** The picked payment mode, else the first of the hospital's list. */
export const modeOf = (draft: DepositDraft, options: DepositOptions): DepositMode | undefined =>
  options.modes.find((m) => m.code === draft.mode) ?? options.modes[0];

export type DepositBody = { amountPaise: number; paymentModeCode: string; referenceNo?: string };

/** What is wrong with a typed deposit: the box, the sentence for the banner, the line under the box. */
export type DepositProblem = {
  field: 'depositAmount' | 'depositMode' | 'depositReference';
  message: string;
  line: string;
};

export const isDepositProblem = (
  value: DepositBody | DepositProblem | null,
): value is DepositProblem => value !== null && 'line' in value;

/** The boxes the API's deposit refusals are about. */
export function depositFieldMap(): FieldMap {
  const lines = staffCopy.ipd.fieldErrors;
  return {
    amountPaise: ['depositAmount', lines.amount],
    paymentModeCode: ['depositMode', lines.paymentMode],
    referenceNo: ['depositReference', lines.reference],
  };
}

/** The deposit to send, what is wrong with it, or null when no amount was typed. */
export function depositBody(
  draft: DepositDraft,
  options: DepositOptions,
): DepositBody | DepositProblem | null {
  if (!draft.amount.trim()) return null;
  const lines = staffCopy.ipd.fieldErrors;
  const paise = parseRupeesToPaise(draft.amount);
  if (!paise) {
    return {
      field: 'depositAmount',
      message: staffCopy.ipd.money.needAmount,
      line: lines.amountInvalid,
    };
  }
  const mode = modeOf(draft, options);
  if (!mode) {
    return {
      field: 'depositMode',
      message: staffCopy.ipd.deposit.noModes,
      line: lines.paymentMode,
    };
  }
  const reference = draft.reference.trim();
  if (mode.requiresReference && !reference) {
    return {
      field: 'depositReference',
      message: fill(staffCopy.ipd.deposit.needReference, { mode: mode.name }),
      line: lines.reference,
    };
  }
  return {
    amountPaise: paise,
    paymentModeCode: mode.code,
    ...(reference ? { referenceNo: reference } : {}),
  };
}

/** "Suggested: ₹5,000.00 for IPD. Suggested: …", or nothing when no amount is set. */
function suggestions(options: DepositOptions): string | undefined {
  const copy = staffCopy.ipd.deposit;
  const parts = [
    options.suggestedPaise > 0
      ? fill(copy.suggestedIpd, { amount: formatPaise(options.suggestedPaise) })
      : '',
    options.suggestedSurgeryPaise > 0
      ? fill(copy.suggestedSurgery, { amount: formatPaise(options.suggestedSurgeryPaise) })
      : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : undefined;
}

/** Amount, payment mode and reference of a deposit. */
export function DepositFields({
  options,
  draft,
  onChange,
  disabled,
  errors = {},
  clear,
}: {
  options: DepositOptions;
  draft: DepositDraft;
  onChange: (next: DepositDraft) => void;
  disabled?: boolean;
  /** The line under each box that stopped the form, and how it goes away while the box is put right. */
  errors?: FieldErrors;
  clear?: (...fields: string[]) => void;
}) {
  const copy = staffCopy.ipd.deposit;
  const mode = modeOf(draft, options);
  return (
    <div className="form-grid">
      <InputField
        label={copy.amount}
        inputMode="decimal"
        value={draft.amount}
        disabled={disabled}
        hint={suggestions(options)}
        error={errors.depositAmount}
        onChange={(e) => {
          clear?.('depositAmount');
          onChange({ ...draft, amount: e.target.value });
        }}
      />
      <SelectField
        label={copy.mode}
        value={mode?.code ?? ''}
        disabled={disabled}
        error={errors.depositMode}
        onChange={(e) => {
          clear?.('depositMode', 'depositReference');
          onChange({ ...draft, mode: e.target.value });
        }}
      >
        {options.modes.map((m) => (
          <option key={m.code} value={m.code}>
            {m.name}
          </option>
        ))}
      </SelectField>
      <InputField
        label={copy.reference}
        value={draft.reference}
        maxLength={64}
        disabled={disabled}
        hint={mode?.requiresReference ? fill(copy.referenceNeeded, { mode: mode.name }) : undefined}
        error={errors.depositReference}
        onChange={(e) => {
          clear?.('depositReference');
          onChange({ ...draft, reference: e.target.value });
        }}
      />
    </div>
  );
}
