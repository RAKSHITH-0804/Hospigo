'use client';

import { useState } from 'react';
import { photoSrc, type PhotoKind } from '@/config/photo';
import { cn } from '@/lib/utils';

export function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

/**
 * The round picture of a person: their photo when they have one, the initials when not (or when the
 * photo cannot be loaded). The photo comes through the web server, privately; its address carries a
 * version so a changed photo shows at once.
 */
export function UserAvatar({
  name,
  userId,
  photoVersion,
  kind,
  className,
}: {
  name: string;
  userId?: string | null;
  photoVersion?: string | null;
  kind: PhotoKind;
  className?: string;
}) {
  const [failedVersion, setFailedVersion] = useState<string | null>(null);
  const showPhoto = Boolean(userId && photoVersion && failedVersion !== photoVersion);
  return (
    <span className={cn('shell-user-avatar', className)} aria-hidden="true">
      {showPhoto ? (
        <img
          className="shell-user-avatar-img"
          src={photoSrc(kind, userId!, photoVersion!)}
          alt=""
          onError={() => setFailedVersion(photoVersion!)}
        />
      ) : (
        initialsFromName(name)
      )}
    </span>
  );
}
