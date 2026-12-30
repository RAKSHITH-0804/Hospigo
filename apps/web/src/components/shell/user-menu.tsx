'use client';

import { ArrowLeftRight, ChevronDown, LogOut, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/account/user-avatar';
import { Menu } from '@/components/ui/menu';
import { Tooltip } from '@/components/ui/tooltip';
import type { PhotoKind } from '@/config/photo';
import { formatRoleLabel, staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';
import { performSignOut } from './sign-out-action';

export function UserMenu({
  displayName,
  email,
  roleCodes,
  branchName,
  hospitalName,
  profileHref,
  userId,
  photoVersion,
  photoKind = 'HOSPITAL',
  onSwitchBranch,
}: {
  displayName: string;
  email: string;
  roleCodes: string[];
  branchName?: string | null;
  hospitalName?: string | null;
  profileHref?: string | null;
  /** The person's id and photo version: with both, the photo replaces the initials. */
  userId?: string | null;
  photoVersion?: string | null;
  photoKind?: PhotoKind;
  /** Only for a person who may change branch: opens the branch list of the top bar. */
  onSwitchBranch?: () => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const roles = roleCodes.length ? roleCodes : [];
  // the line under the name: the first role and the branch
  const meta = [roles[0] ? formatRoleLabel(roles[0]) : null, branchName]
    .filter(Boolean)
    .join(' · ');

  return (
    <Menu
      label={staffCopy.shell.userMenuAria}
      className="shell-user-menu"
      panelClassName="shell-user-menu-panel"
      trigger={(props) => (
        <button
          type="button"
          className="shell-user-menu-trigger"
          aria-label={staffCopy.shell.userMenuAria}
          {...props}
        >
          <UserAvatar
            name={displayName}
            userId={userId}
            photoVersion={photoVersion}
            kind={photoKind}
          />
          <span className="shell-user-text">
            <span className="shell-user-name">{displayName}</span>
            <span className="shell-user-meta">{meta}</span>
          </span>
          <ChevronDown aria-hidden="true" className="shell-user-chevron" />
        </button>
      )}
    >
      {({ close }) => (
        <>
          <div className="shell-user-menu-header">
            <UserAvatar
              name={displayName}
              userId={userId}
              photoVersion={photoVersion}
              kind={photoKind}
              className="shell-user-avatar-lg"
            />
            <div className="shell-user-menu-identity">
              <span className="shell-user-menu-name">{displayName}</span>
              <Tooltip content={email} side="bottom">
                <span className="shell-user-menu-email" tabIndex={0}>
                  {email}
                </span>
              </Tooltip>
              {hospitalName ? <span className="shell-user-menu-line">{hospitalName}</span> : null}
              {branchName ? <span className="shell-user-menu-line">{branchName}</span> : null}
              <div className="shell-user-menu-roles" data-testid="user-menu-roles">
                {roles.map((code) => (
                  <Badge key={code} variant="neutral">
                    {formatRoleLabel(code)}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
          {profileHref ? (
            <Link
              href={profileHref}
              role="menuitem"
              data-menu-item
              className={cn('shell-user-menu-item')}
              onClick={close}
            >
              <UserRound aria-hidden="true" className="shell-menu-icon" />
              {staffCopy.shell.myProfile}
            </Link>
          ) : null}
          {onSwitchBranch ? (
            <button
              type="button"
              role="menuitem"
              data-menu-item
              className={cn('shell-user-menu-item')}
              onClick={() => {
                close();
                onSwitchBranch();
              }}
            >
              <ArrowLeftRight aria-hidden="true" className="shell-menu-icon" />
              {staffCopy.shell.switchBranch}
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            data-menu-item
            className={cn('shell-user-menu-item')}
            disabled={pending}
            onClick={() => {
              setPending(true);
              void performSignOut(router);
            }}
          >
            <LogOut aria-hidden="true" className="shell-menu-icon" />
            {pending ? staffCopy.signingOut : staffCopy.signOut}
          </button>
        </>
      )}
    </Menu>
  );
}
