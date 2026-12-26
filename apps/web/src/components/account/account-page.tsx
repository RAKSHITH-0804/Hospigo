'use client';

import { Alert } from '@/components/ui/alert';
import { useState, type ReactNode } from 'react';
import { PhotoBlock } from '@/components/account/photo-block';
import { AccountDetails } from '@/components/account/account-details';
import { EmailChange } from '@/components/account/email-change';
import { PasswordChange } from '@/components/account/password-change';
import { SettingBlock } from '@/components/settings/setting-block';
import { HelpToldContext, SettingsHelp, type HelpPage } from '@/components/settings/settings-help';
import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor } from '@/lib/patients/client';
import type { AccountView } from '@/lib/staff/types';

/** The account help, followed by every line of the other help when there is one. */
function helpOfPage(moreId: string | undefined): HelpPage | undefined {
  const pages = staffCopy.settings.help.pages;
  const own = pages['account'];
  const more = moreId ? pages[moreId] : undefined;
  if (!own || !more) return own;
  return {
    what: `${own.what} ${more.what}`,
    steps: [...own.steps, ...more.steps],
    example: `${own.example} ${more.example}`,
    good: [...own.good, ...more.good],
  };
}

/**
 * "My profile" for every signed-in person: the identity card (photo and read-only facts), then the
 * personal details beside the security block (email and password). Role-specific parts (for example the doctor's printed details) arrive as `children` and
 * are shown below.
 */
export function AccountPage({
  initial,
  initialErrorCode,
  photoVersion = null,
  moreHelpPageId,
  children,
}: {
  initial: AccountView | null;
  initialErrorCode: string | null;
  /** Short tag of my current photo (from the session), or null. */
  photoVersion?: string | null;
  /** Help of a role-specific part shown below: told in this page's one help block. */
  moreHelpPageId?: string;
  children?: ReactNode;
}) {
  const copy = staffCopy.account;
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
      <SettingsHelp pageId="account" page={helpOfPage(moreHelpPageId)} />
      <PhotoBlock
        kind="HOSPITAL"
        userId={account.id}
        name={account.name}
        photoVersion={photoVersion}
      >
        <dl className="profile-meta">
          {[
            [copy.details.code, account.code],
            [copy.details.branches, account.branches.join(', ') || copy.details.none],
            [copy.details.roles, account.roles.join(', ') || copy.details.none],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="type-small text-muted-foreground">{label}</dt>
              <dd className="type-label-strong">{value}</dd>
            </div>
          ))}
        </dl>
      </PhotoBlock>
      <div className="settings-columns profile-grid">
        <AccountDetails account={account} onChanged={setAccount} />
        <section className="settings-block profile-security" aria-labelledby="profile-security">
          <h2 id="profile-security" className="section-heading">
            {copy.security}
          </h2>
          <EmailChange account={account} onChanged={setAccount} />
          <PasswordChange />
        </section>
      </div>
      <HelpToldContext.Provider value={moreHelpPageId}>{children}</HelpToldContext.Provider>
    </>
  );
}
