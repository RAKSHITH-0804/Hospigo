'use client';

import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import { PasswordInput } from '@/components/ui/password-input';

/**
 * A field of a sign-in or password page: a label tied to the input (htmlFor), and an error text that
 * is tied to it too (aria-describedby, aria-invalid). `password` gives the box with the eye button
 * that shows or hides what was typed.
 */
export type AuthFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  label: string;
  type?: 'text' | 'email' | 'password';
  error?: string | null;
};

export const AuthField = forwardRef<HTMLInputElement, AuthFieldProps>(function AuthField(
  { label, type = 'text', error, className, ...props },
  ref,
) {
  const id = useId();
  const errorId = `${id}-error`;
  const shared = {
    id,
    ref,
    className: 'field-input',
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errorId : undefined,
    ...props,
  };
  return (
    <div className={className ?? 'auth-field'}>
      <label htmlFor={id} className="field-label-text">
        {label}
      </label>
      {type === 'password' ? <PasswordInput {...shared} /> : <input {...shared} type={type} />}
      {error ? (
        <p id={errorId} role="alert" className="type-small text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
});
