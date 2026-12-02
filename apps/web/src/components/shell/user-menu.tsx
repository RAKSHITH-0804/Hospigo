'use client';

import { LogOut, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Menu } from '@/components/ui/menu';
import { Tooltip } from '@/components/ui/tooltip';
import { formatRoleLabel, staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';
import { performSignOut } from './sign-out-action';

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

export function UserMenu({
  displayName,
  email,
  roleCodes,
  branchName,
  hospitalName,
  profileHref,
}: {
  displayName: string;
  email: string;
  roleCodes: string[];
  branchName?: string | null;
  hospitalName?: string | null;
  profileHref?: string | null;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const roles = roleCodes.length ? roleCodes : [];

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
          <span className="shell-user-avatar" aria-hidden="true">
            {initialsFromName(displayName)}
          </span>
          <span className="shell-user-name type-label">{displayName}</span>
        </button>
      )}
    >
      {({ close }) => (
        <>
          <div className="shell-user-menu-header">
            <span className="shell-user-avatar shell-user-avatar-lg" aria-hidden="true">
              {initialsFromName(displayName)}
            </span>
            <div className="shell-user-menu-identity">
              <span className="shell-user-menu-name">{displayName}</span>
              <Tooltip content={email} side="bottom">
                <span className="shell-user-menu-email" tabIndex={0}>
                  {email}
                </span>
              </Tooltip>
              <div className="shell-user-menu-roles" data-testid="user-menu-roles">
                {roles.map((code) => (
                  <Badge key={code} variant="neutral">
                    {formatRoleLabel(code)}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
          <dl className="shell-user-menu-dl">
            {branchName ? (
              <div className="shell-user-menu-row">
                <dt>{staffCopy.shell.branchCaption}</dt>
                <dd title={branchName}>{branchName}</dd>
              </div>
            ) : null}
            {hospitalName ? (
              <div className="shell-user-menu-row">
                <dt>{staffCopy.shell.hospitalCaption}</dt>
                <dd title={hospitalName}>{hospitalName}</dd>
              </div>
            ) : null}
          </dl>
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
