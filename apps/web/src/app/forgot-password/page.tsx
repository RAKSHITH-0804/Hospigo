'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { AuthField } from '@/components/auth/auth-field';
import { AuthLayout } from '@/components/auth/auth-layout';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.auth;

type LoginTab = 'hospital' | 'hq';
type FormError = 'rate_limited' | 'unavailable' | null;

export default function ForgotPasswordPage() {
  const [tab, setTab] = useState<LoginTab>('hospital');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FormError>(null);
  const [accepted, setAccepted] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'hq') {
      setTab('hq');
    }
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setAccepted(false);
    setPending(true);
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '');
    const accessCode = String(form.get('accessCode') ?? '');
    const path = tab === 'hospital' ? '/api/auth/forgot-password' : '/api/auth/hq-forgot-password';
    const body = tab === 'hospital' ? { accessCode, email } : { email };

    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (response.status === 429) {
        setError('rate_limited');
        return;
      }
      if (response.status === 503 || response.status === 502) {
        setError('unavailable');
        return;
      }
      if (response.status === 202) {
        setAccepted(true);
        return;
      }
      if (!response.ok) {
        setError('unavailable');
        return;
      }
      setAccepted(true);
    } catch {
      setError('unavailable');
    } finally {
      setPending(false);
    }
  }

  const errorText =
    error === 'rate_limited'
      ? sessionConfig.errorRateLimited
      : error === 'unavailable'
        ? sessionConfig.errorUnavailable
        : null;

  return (
    <AuthLayout headline={copy.forgotHeadline}>
      <div className="cluster-between mb-[var(--space-3)]">
        <h1 className="type-heading font-medium">{copy.forgotTitle}</h1>
      </div>

      <div role="tablist" aria-label={copy.accountType} className="login-tabs">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'hospital'}
          className="login-tab"
          disabled={pending}
          onClick={() => {
            setTab('hospital');
            setError(null);
            setAccepted(false);
          }}
        >
          {copy.tabHospital}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'hq'}
          className="login-tab"
          disabled={pending}
          onClick={() => {
            setTab('hq');
            setError(null);
            setAccepted(false);
          }}
        >
          {copy.tabHq}
        </button>
      </div>

      {accepted ? (
        <p role="status" className="type-label mt-[var(--space-3)] text-muted-foreground">
          {sessionConfig.forgotPasswordConfirmation}
        </p>
      ) : null}

      <form className="login-form" onSubmit={onSubmit} noValidate>
        {tab === 'hospital' ? (
          <AuthField
            label={copy.accessCode}
            name="accessCode"
            autoComplete="organization"
            required
            disabled={pending}
          />
        ) : null}
        <AuthField
          label={copy.email}
          name="email"
          type="email"
          autoComplete="username"
          required
          disabled={pending}
          aria-describedby={errorText ? 'forgot-error' : undefined}
        />
        {errorText ? (
          <div id="forgot-error" tabIndex={-1}>
            <Alert tone="danger">{errorText}</Alert>
          </div>
        ) : null}
        <Button type="submit" className="touch-target" disabled={pending}>
          {pending ? copy.sending : copy.sendReset}
        </Button>
      </form>

      <p className="type-label mt-[var(--space-4)]">
        <Link
          href={sessionConfig.loginPath}
          className="touch-target inline-flex items-center text-primary underline-offset-4 hover:underline"
        >
          {copy.backToSignIn}
        </Link>
      </p>
    </AuthLayout>
  );
}
