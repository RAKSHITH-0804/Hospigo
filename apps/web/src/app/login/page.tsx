'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AuthField } from '@/components/auth/auth-field';
import { AuthLayout } from '@/components/auth/auth-layout';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.auth;

type FormError = 'invalid' | 'rate_limited' | 'unavailable' | null;

export default function LoginPage() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FormError>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  // Focus moves to the first error or notice, so it is read at once.
  useEffect(() => {
    if (error || notice) {
      messageRef.current?.focus();
    }
  }, [error, notice]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const flag = params.get('notice');
    if (flag === sessionConfig.passwordUpdatedNotice) {
      setNotice(sessionConfig.passwordUpdatedNoticeText);
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '');
    const password = String(form.get('password') ?? '');
    const accessCode = String(form.get('accessCode') ?? '');

    // One form: a blank access code is an Indigo person, an access code is a hospital user.
    const indigo = accessCode.trim() === '';
    const path = indigo ? '/api/auth/hq-login' : '/api/auth/hospital-login';
    const body = indigo ? { email, password } : { accessCode, email, password };

    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (response.status === 401) {
        setError('invalid');
        return;
      }
      if (response.status === 429) {
        setError('rate_limited');
        return;
      }
      if (response.status === 503) {
        setError('unavailable');
        return;
      }
      if (!response.ok) {
        setError('unavailable');
        return;
      }
      const data = (await response.json()) as { mustChangePassword?: boolean };
      if (data.mustChangePassword) {
        router.replace(sessionConfig.changePasswordPath);
        router.refresh();
        return;
      }
      router.replace(indigo ? sessionConfig.homeHq : sessionConfig.landingHospital);
      router.refresh();
    } catch {
      setError('unavailable');
    } finally {
      setPending(false);
    }
  }

  const errorText =
    error === 'invalid'
      ? sessionConfig.errorInvalidCredentials
      : error === 'rate_limited'
        ? sessionConfig.errorRateLimited
        : error === 'unavailable'
          ? sessionConfig.errorUnavailable
          : null;

  const forgotHref = sessionConfig.forgotPasswordPath;

  return (
    <AuthLayout headline={copy.brandTagline}>
      <div className="cluster-between mb-[var(--space-3)]">
        <h1 className="type-heading font-medium">{copy.signIn}</h1>
      </div>
      <p className="login-hint type-label text-muted-foreground">{copy.signInHint}</p>

      {notice ? (
        <div ref={messageRef} tabIndex={-1} className="mb-[var(--space-3)]">
          <Alert tone="success">{notice}</Alert>
        </div>
      ) : null}

      <form className="login-form" onSubmit={onSubmit} noValidate>
        <AuthField
          label={copy.accessCode}
          name="accessCode"
          autoComplete="organization"
          disabled={pending}
        />
        <AuthField
          label={copy.email}
          name="email"
          type="email"
          autoComplete="username"
          required
          disabled={pending}
          aria-invalid={error === 'invalid' ? true : undefined}
          aria-describedby={errorText ? 'login-error' : undefined}
        />
        <AuthField
          label={copy.password}
          name="password"
          type="password"
          autoComplete="current-password"
          required
          disabled={pending}
          aria-invalid={error === 'invalid' ? true : undefined}
          aria-describedby={errorText ? 'login-error' : undefined}
        />
        {errorText ? (
          <div id="login-error" ref={messageRef} tabIndex={-1}>
            <Alert tone="danger">{errorText}</Alert>
          </div>
        ) : null}
        <Button type="submit" className="touch-target" disabled={pending}>
          {pending ? copy.signingIn : copy.signIn}
        </Button>
      </form>

      <p className="type-label mt-[var(--space-3)]">
        <Link
          href={forgotHref}
          className="touch-target inline-flex items-center text-primary underline-offset-4 hover:underline"
        >
          {copy.forgotLink}
        </Link>
      </p>
    </AuthLayout>
  );
}
