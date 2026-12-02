'use client';

import { PasswordLinkForm } from '@/components/auth/password-link-form';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.auth;

export default function ResetPasswordPage() {
  return (
    <PasswordLinkForm
      endpoint="/api/auth/reset-password"
      title={copy.resetTitle}
      hint={copy.chooseNew}
      submitLabel={copy.updatePassword}
    />
  );
}
