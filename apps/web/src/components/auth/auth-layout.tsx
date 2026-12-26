import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { staffCopy } from '@/config/staff-copy';

/**
 * The frame of every sign-in and password page: a dark brand panel on the left (the Hospigo name, a
 * line and a pulse drawing) and the form card on the right; one column on a phone. The brand panel is
 * generic on purpose: it never shows a hospital or branch name, because nobody is signed in yet.
 */
export function AuthLayout({
  children,
  headline,
  subtitle,
}: {
  children: ReactNode;
  headline?: string;
  subtitle?: string;
}) {
  const copy = staffCopy.auth;
  return (
    <div className="login-page auth-split">
      <section className="login-brand-panel">
        <p className="auth-brand-name">
          <span className="shell-brand-mark" aria-hidden="true">
            {staffCopy.brandMark}
          </span>
          <span className="auth-brand-word">{staffCopy.brand}</span>
        </p>
        <div className="login-brand-copy">
          <svg className="auth-pulse" viewBox="0 0 480 120" aria-hidden="true" focusable="false">
            <path d="M0 60 H150 L180 60 L200 90 L228 8 L256 110 L280 40 L296 60 H480" />
            <circle cx="228" cy="60" r="44" />
            <circle cx="228" cy="60" r="30" />
          </svg>
          {/* not a heading: this panel is hidden on a phone, so each page’s form carries the h1 */}
          <p className="auth-headline type-title max-w-[var(--size-form-card-max)] font-semibold leading-tight">
            {headline ?? copy.brandTagline}
          </p>
          <p className="type-label mt-[var(--space-3)] text-login-brand-foreground/80">
            {subtitle ?? copy.product}
          </p>
        </div>
        <p className="auth-brand-footer type-small text-login-brand-foreground/70">
          {staffCopy.brand} · {copy.product}
        </p>
      </section>
      <section className="login-form-panel">
        <ThemeToggle />
        <div className="login-form-card">{children}</div>
      </section>
    </div>
  );
}
