'use client';

import { Alert } from '@/components/ui/alert';
import { useState, type ReactNode } from 'react';
import { PhotoBlock } from '@/components/account/photo-block';
import { AccountDetails } from '@/components/account/account-details';
import { EmailChange } from '@/components/account/email-change';
import { PasswordChange } from '@/components/account/password-change';
import { SettingBlock } from '@/components/settings/setting-block';
import { SettingsHelp } from '@/components/settings/settings-help';
import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor } from '@/lib/patients/client';
import type { AccountView } from '@/lib/staff/types';

/**
 * "My profile" for every signed-in person: details, email and password, side by side on wide
 * screens. Role-specific parts (for example the doctor's printed details) arrive as `children` and
 * are shown below.
 */
export function AccountPage({
  initial,
  initialErrorCode,
  photoVersion = null,
  children,
}: {
  initial: AccountView | null;
  initialErrorCode: string | null;
  /** Short tag of my current photo (from the session), or null. */
  photoVersion?: string | null;
  children?: ReactNode;
}) {
  const [account, setAccount] = useState(initial);
  if (!account) {
    return (
      <SettingBlock title={staffCopy.account.title} description={staffCopy.account.description}>
        <Alert tone="danger">
          {initialErrorCode ? errorMessageFor(initialErrorCode) : staffCopy.account.loadError}
        </Alert>
      </SettingBlock>
    );
  }
  return (
    <>
      <SettingsHelp pageId="account" />
      <div className="settings-columns">
        <div className="section-stack">
          <PhotoBlock
            kind="HOSPITAL"
            userId={account.id}
            name={account.name}
            photoVersion={photoVersion}
          />
          <AccountDetails account={account} onChanged={setAccount} />
        </div>
        <div className="section-stack">
          <EmailChange account={account} onChanged={setAccount} />
          <PasswordChange />
        </div>
      </div>
      {children}
    </>
  );
}
