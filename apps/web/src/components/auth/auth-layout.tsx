import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { staffCopy } from '@/config/staff-copy';

/**
 * The frame of every sign-in and password page: one bordered card, a navy brand half (the Hospigo
 * name, a headline and one line) beside the form; stacked with the navy half on top when narrow. The
 * brand half is generic on purpose: it never shows a hospital or branch name, because nobody is
 * signed in yet.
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
    <div className="login-page auth-page">
      <ThemeToggle />
      <div className="auth-card">
        <section className="login-brand-panel auth-brand">
          <p className="auth-brand-name">
            <span className="shell-brand-mark" aria-hidden="true">
              {staffCopy.brandMark}
            </span>
            <span className="auth-brand-word">{staffCopy.brand}</span>
          </p>
          {/* not a heading: each page’s form carries the h1 */}
          <p className="auth-headline">{headline ?? copy.brandTagline}</p>
          <p className="auth-line">{subtitle ?? copy.product}</p>
        </section>
        <section className="auth-form-side">{children}</section>
      </div>
    </div>
  );
}
