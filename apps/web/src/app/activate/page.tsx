'use client';

import { PasswordLinkForm } from '@/components/auth/password-link-form';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.auth;

export default function ActivatePage() {
  return (
    <PasswordLinkForm
      endpoint="/api/auth/activate"
      title={copy.activateTitle}
      hint={copy.chooseActivate}
      submitLabel={copy.activate}
    />
  );
}
