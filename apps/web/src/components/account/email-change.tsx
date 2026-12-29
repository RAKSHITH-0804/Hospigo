'use client';

import { useState, type FormEvent } from 'react';
import { Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { staffCopy } from '@/config/staff-copy';
import { confirmEmailChange, requestEmailChange } from '@/lib/staff/client';
import { staffErrorMessage } from '@/lib/staff/errors';
import type { AccountView } from '@/lib/staff/types';

const copy = staffCopy.account.email;

type Step = 'idle' | 'typing' | 'code';

/**
 * Change the email address: type the NEW address and the current password, a code is sent there, type
 * the code. The old address keeps working until the code is confirmed, so a typing mistake cannot lock
 * anyone out.
 */
export function EmailChange({
  account,
  onChanged,
}: {
  account: AccountView;
  onChanged: (account: AccountView) => void;
}) {
  const [step, setStep] = useState<Step>('idle');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  function reset() {
    setStep('idle');
    setEmail('');
    setPassword('');
    setCode('');
    setMessage(null);
  }

  async function onSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working) {
      return;
    }
    setWorking(true);
    setMessage(null);
    const result = await requestEmailChange(email.trim(), password);
    setWorking(false);
    if (!result.ok) {
      setMessage({ kind: 'error', text: staffErrorMessage(result) });
      return;
    }
    setSentTo(email.trim());
    setPassword('');
    setStep('code');
    setMessage({ kind: 'ok', text: copy.sent.replace('{email}', email.trim()) });
  }

  async function onConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working) {
      return;
    }
    setWorking(true);
    setMessage(null);
    const result = await confirmEmailChange(code.trim());
    setWorking(false);
    if (!result.ok) {
      setMessage({ kind: 'error', text: staffErrorMessage(result) });
      return;
    }
    onChanged(result.data);
    setStep('idle');
    setEmail('');
    setCode('');
    setMessage({ kind: 'ok', text: copy.changed });
  }

  return (
    <section className="profile-security-part" aria-label={copy.title}>
      <div className="profile-security-row">
        <Mail aria-hidden="true" />
        <h3>{copy.title}</h3>
        <p className="profile-security-value">{account.email}</p>
        {step === 'idle' ? (
          <Button
            type="button"
            variant="link"
            className="profile-security-action touch-target"
            onClick={() => setStep('typing')}
          >
            {copy.change}
          </Button>
        ) : null}
      </div>
      <div className="profile-security-flow">
        {step !== 'idle' ? (
          <>
            <h3>{copy.change}</h3>
            <p className="type-small text-muted-foreground">{copy.description}</p>
          </>
        ) : null}
        {step === 'typing' ? (
          <form onSubmit={(event) => void onSend(event)} noValidate className="profile-form">
            <fieldset disabled={working} className="profile-form">
              <InputField
                label={copy.newEmail}
                type="email"
                value={email}
                autoComplete="off"
                onChange={(event) => setEmail(event.target.value)}
              />
              <InputField
                label={copy.currentPassword}
                type="password"
                value={password}
                autoComplete="current-password"
                onChange={(event) => setPassword(event.target.value)}
              />
            </fieldset>
            <div className="profile-foot">
              <Button type="button" variant="outline" disabled={working} onClick={reset}>
                {copy.cancel}
              </Button>
              <Button type="submit" disabled={working} className="touch-target">
                {working ? copy.sending : copy.sendCode}
              </Button>
            </div>
          </form>
        ) : null}
        {step === 'code' ? (
          <form onSubmit={(event) => void onConfirm(event)} noValidate className="profile-form">
            <p className="type-small text-muted-foreground">{sentTo}</p>
            <fieldset disabled={working} className="profile-form">
              <InputField
                label={copy.code}
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </fieldset>
            <div className="profile-foot">
              <Button type="button" variant="outline" disabled={working} onClick={reset}>
                {copy.cancel}
              </Button>
              <Button type="submit" disabled={working} className="touch-target">
                {working ? copy.confirming : copy.confirm}
              </Button>
            </div>
          </form>
        ) : null}
        <p
          role={message?.kind === 'error' ? 'alert' : 'status'}
          className={`settings-flash settings-flash-lazy type-label ${message?.kind === 'error' ? 'text-destructive' : 'text-foreground'}`}
        >
          {message?.text ?? ''}
        </p>
      </div>
    </section>
  );
}
