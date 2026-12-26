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
import { takeActionTokenFromHash } from '@/lib/auth/action-token-hash';

const copy = staffCopy.auth;

type FormError = 'mismatch' | 'invalid_link' | 'validation' | 'rate_limited' | 'unavailable' | null;

/**
 * The page behind an e-mailed link where a person chooses a password: the reset link (forgot
 * password) and the activation link (a new account) are the same page with different words and a
 * different route. The one-time token is taken from the address fragment once, kept in memory, and
 * never shown. Errors are tied to the field they belong to, and focus moves to the first error.
 */
export function PasswordLinkForm({
  endpoint,
  title,
  hint,
  submitLabel,
}: {
  endpoint: string;
  title: string;
  hint: string;
  submitLabel: string;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const tokenRef = useRef<string | null>(null);
  const capturedRef = useRef(false);
  const confirmRef = useRef<HTMLInputElement>(null);
  const newRef = useRef<HTMLInputElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const [tokenReady, setTokenReady] = useState(false);
  const [hasToken, setHasToken] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FormError>(null);

  useEffect(() => {
    // Strict Mode may run this effect twice; capture only once per mount instance.
    // takeActionTokenFromHash is also module-idempotent across remounts.
    if (capturedRef.current) {
      return;
    }
    capturedRef.current = true;
    const token = takeActionTokenFromHash();
    tokenRef.current = token;
    setHasToken(Boolean(token));
    setTokenReady(true);
  }, []);

  // Focus goes to the first thing that went wrong: the field for a mismatch, the message otherwise.
  useEffect(() => {
    if (error === 'mismatch') {
      confirmRef.current?.focus();
    } else if (error === 'validation') {
      newRef.current?.focus();
    } else if (error) {
      alertRef.current?.focus();
    }
  }, [error]);

  async function submitForm(form: HTMLFormElement) {
    setError(null);
    const token = tokenRef.current;
    if (!token) {
      setError('invalid_link');
      return;
    }
    const data = new FormData(form);
    const newPassword = String(data.get('newPassword') ?? '');
    const confirm = String(data.get('confirmPassword') ?? '');
    if (newPassword !== confirm) {
      setError('mismatch');
      return;
    }
    setPending(true);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword }),
      });
      if (response.status === 204) {
        router.replace(
          `${sessionConfig.loginPath}?notice=${encodeURIComponent(sessionConfig.passwordUpdatedNotice)}`,
        );
        return;
      }
      const payload = (await response.json().catch(() => null)) as { code?: string } | null;
      if (response.status === 400 && payload?.code === 'INVALID_LINK') {
        setError('invalid_link');
        return;
      }
      if (response.status === 400 || payload?.code === 'VALIDATION') {
        setError('validation');
        return;
      }
      if (response.status === 429 || payload?.code === 'RATE_LIMITED') {
        setError('rate_limited');
        return;
      }
      setError('unavailable');
    } catch {
      setError('unavailable');
    } finally {
      setPending(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitForm(event.currentTarget);
  }

  function onRetry() {
    const form = formRef.current;
    if (form) {
      void submitForm(form);
    }
  }

  const fieldError = error === 'validation' ? sessionConfig.errorPasswordValidation : null;
  const confirmError = error === 'mismatch' ? copy.mismatch : null;
  const alertText =
    error === 'rate_limited'
      ? sessionConfig.errorRateLimited
      : error === 'unavailable'
        ? sessionConfig.errorUnavailable
        : null;

  if (!tokenReady) {
    return (
      <AuthLayout>
        <h1 className="sr-only">{title}</h1>
        <p role="status" className="type-label text-muted-foreground">
          {copy.loading}
        </p>
      </AuthLayout>
    );
  }

  if (!hasToken || error === 'invalid_link') {
    return (
      <AuthLayout>
        <h1 className="type-heading font-medium">{title}</h1>
        <div ref={alertRef} tabIndex={-1} className="mt-[var(--space-3)]">
          <Alert tone="danger">{sessionConfig.errorInvalidLink}</Alert>
        </div>
        <p className="type-label mt-[var(--space-4)]">
          <Link
            href={sessionConfig.forgotPasswordPath}
            className="touch-target inline-flex items-center text-primary underline-offset-4 hover:underline"
          >
            {copy.requestNewLink}
          </Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1 className="type-heading font-medium">{title}</h1>
      <p className="type-label mt-[var(--space-2)] text-muted-foreground">{hint}</p>
      {alertText ? (
        <div ref={alertRef} tabIndex={-1} className="mt-[var(--space-3)]">
          <Alert tone="danger">{alertText}</Alert>
        </div>
      ) : null}
      <form ref={formRef} className="login-form mt-[var(--space-4)]" onSubmit={onSubmit} noValidate>
        <AuthField
          ref={newRef}
          label={copy.newPassword}
          name="newPassword"
          type="password"
          autoComplete="new-password"
          required
          disabled={pending}
          error={fieldError}
        />
        <AuthField
          ref={confirmRef}
          label={copy.confirmNewPassword}
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
          disabled={pending}
          error={confirmError}
        />
        <div className="flex flex-wrap gap-[var(--space-2)]">
          <Button type="submit" className="touch-target" disabled={pending}>
            {pending ? copy.saving : submitLabel}
          </Button>
          {error === 'unavailable' ? (
            <Button
              type="button"
              variant="outline"
              className="touch-target"
              disabled={pending}
              onClick={onRetry}
            >
              {copy.retry}
            </Button>
          ) : null}
        </div>
      </form>
    </AuthLayout>
  );
}
