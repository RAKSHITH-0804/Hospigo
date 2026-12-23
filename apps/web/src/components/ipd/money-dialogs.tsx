'use client';

import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useBedChange as useDialogSave } from '@/components/ipd/bed-dialogs';
import {
  depositBody,
  DepositFields,
  NO_DEPOSIT,
  useDepositOptions,
} from '@/components/ipd/deposit-fields';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { formatPaise, parseRupeesToPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import type { AccountView } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { newIdempotencyKey } from '@/lib/opd/client';
import { printDirect, printPaths } from '@/lib/print/direct-print';

type Props = { onClose: () => void; onDone: () => void };

/** A money window: one key while it is open, so a double click or a retry cannot post twice. */
function MoneyDialog({
  title,
  submitLabel,
  path,
  check,
  onClose,
  onDone,
  children,
}: Omit<Props, 'onDone'> & {
  onDone: (made?: { id: string }) => void;
  title: string;
  submitLabel: string;
  path: string;
  /** The body to send, or the sentence that says what is missing. */
  check: () => object | string;
  children: ReactNode;
}) {
  const key = useRef(newIdempotencyKey());
  const change = useDialogSave(onDone);
  const close = () => change.close(onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = check();
    if (typeof body === 'string') {
      change.setError(body);
      return;
    }
    void change.send(path, { ...body, idempotencyKey: key.current });
  }

  return (
    <Modal form title={title} onClose={close}>
      <form className="section-stack" noValidate onSubmit={submit}>
        {change.error ? <Alert tone="danger">{change.error}</Alert> : null}
        {children}
        <div className="settings-actions">
          <Button type="submit" disabled={change.saving} className="touch-target">
            {change.saving ? staffCopy.ipd.admit.saving : submitLabel}
          </Button>
          <Button type="button" variant="outline" disabled={change.saving} onClick={close}>
            {staffCopy.ipd.setup.cancel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function AddChargeDialog({
  admissionId,
  account,
  ...props
}: Props & { admissionId: string; account: AccountView }) {
  const copy = staffCopy.ipd.money;
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [price, setPrice] = useState('');
  const [date, setDate] = useState(account.today);
  const paise = parseRupeesToPaise(price);
  const count = /^\d{1,4}$/.test(quantity) ? Number(quantity) : 0;

  return (
    <MoneyDialog
      {...props}
      title={copy.addCharge}
      submitLabel={copy.addCharge}
      path={`admissions/${admissionId}/charges`}
      check={() => {
        if (!description.trim()) return copy.needDescription;
        if (count < 1) return copy.needQuantity;
        if (!paise) return copy.needAmount;
        if (!date) return copy.needDate;
        return { description, quantity: count, unitPricePaise: paise, date };
      }}
    >
      <InputField
        label={copy.description}
        value={description}
        maxLength={120}
        onChange={(e) => setDescription(e.target.value)}
      />
      <div className="form-grid">
        <InputField
          label={copy.quantity}
          inputMode="numeric"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
        <InputField
          label={copy.price}
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          hint={
            paise && count ? copy.total.replace('{amount}', formatPaise(paise * count)) : undefined
          }
        />
        <InputField
          label={copy.date}
          type="date"
          value={date}
          min={account.admittedOn}
          max={account.today}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
    </MoneyDialog>
  );
}

export function DiscountDialog({ admissionId, ...props }: Props & { admissionId: string }) {
  const copy = staffCopy.ipd.money;
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  return (
    <MoneyDialog
      {...props}
      title={copy.giveDiscount}
      submitLabel={copy.giveDiscount}
      path={`admissions/${admissionId}/discounts`}
      check={() => {
        const paise = parseRupeesToPaise(amount);
        if (!paise) return copy.needAmount;
        if (!reason.trim()) return copy.needReason;
        return { amountPaise: paise, reason };
      }}
    >
      <InputField
        label={copy.discountAmount}
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <InputField
        label={copy.reason}
        value={reason}
        maxLength={160}
        onChange={(e) => setReason(e.target.value)}
      />
    </MoneyDialog>
  );
}

/** Take a charge or a discount back, whole, with a reason. */
export function ReverseDialog({
  target,
  ...props
}: Props & {
  target: { path: string; title: string };
}) {
  const copy = staffCopy.ipd.money;
  const [reason, setReason] = useState('');
  return (
    <MoneyDialog
      {...props}
      title={target.title}
      submitLabel={copy.reverse}
      path={target.path}
      check={() => (reason.trim() ? { reason } : copy.needReason)}
    >
      <p className="type-label">{copy.reverseText}</p>
      <InputField
        label={copy.reason}
        value={reason}
        maxLength={160}
        onChange={(e) => setReason(e.target.value)}
      />
    </MoneyDialog>
  );
}

/** Take a deposit; its receipt goes to the print window as soon as it is saved. */
export function DepositDialog({ admissionId, onClose, onDone }: Props & { admissionId: string }) {
  const copy = staffCopy.ipd.deposit;
  const { options, failed } = useDepositOptions(true);
  const [draft, setDraft] = useState(NO_DEPOSIT);
  return (
    <MoneyDialog
      title={staffCopy.ipd.money.takeDeposit}
      submitLabel={copy.submit}
      path={`admissions/${admissionId}/deposits`}
      onClose={onClose}
      onDone={(made) => {
        if (made) void printDirect(printPaths.depositReceipt(made.id));
        onDone();
      }}
      check={() => {
        if (!options) return copy.optionsFailed;
        return depositBody(draft, options) ?? staffCopy.ipd.money.needAmount;
      }}
    >
      {failed ? <Alert tone="danger">{copy.optionsFailed}</Alert> : null}
      {options ? (
        <DepositFields options={options} draft={draft} onChange={setDraft} />
      ) : failed ? null : (
        <p className="type-label">{staffCopy.kit.loading}</p>
      )}
    </MoneyDialog>
  );
}

/** Ask for part of the deposit back; another person approves it. */
export function RefundRequestDialog({
  admissionId,
  refundablePaise,
  ...props
}: Props & { admissionId: string; refundablePaise: number }) {
  const copy = staffCopy.ipd.money;
  // everything that can still go back, in rupees, ready to change
  const [amount, setAmount] = useState((refundablePaise / 100).toFixed(2));
  const [reason, setReason] = useState('');
  return (
    <MoneyDialog
      {...props}
      title={copy.requestRefund}
      submitLabel={copy.requestRefund}
      path={`admissions/${admissionId}/refund-requests`}
      check={() => {
        const paise = parseRupeesToPaise(amount);
        if (!paise) return copy.needAmount;
        if (paise > refundablePaise) {
          return fill(copy.aboveRefundable, { amount: formatPaise(refundablePaise) });
        }
        if (!reason.trim()) return copy.needReason;
        return { amountPaise: paise, reason };
      }}
    >
      <p className="type-label">{fill(copy.canReturn, { amount: formatPaise(refundablePaise) })}</p>
      <InputField
        label={copy.refundAmount}
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <InputField
        label={copy.refundReason}
        value={reason}
        maxLength={160}
        onChange={(e) => setReason(e.target.value)}
      />
      <p className="type-small text-muted-foreground">{copy.askNote}</p>
    </MoneyDialog>
  );
}
