'use client';

import { ArrowLeft } from 'lucide-react';
import { staffCopy } from '@/config/staff-copy';
import { useBack } from '@/lib/nav/nav-history';

/**
 * The one Back button of the shell (HQ and hospital app). It goes to the last page the person opened
 * inside the app, or to the parent page of the route when there is none, and is not shown on the two
 * home pages. It never leaves the app; the unsaved-changes question still comes first.
 */
export function BackButton() {
  const { target, goBack } = useBack();
  if (!target) {
    return null;
  }
  return (
    <button
      type="button"
      className="shell-back-button no-print"
      aria-label={staffCopy.back}
      data-testid="shell-back"
      onClick={goBack}
    >
      <ArrowLeft aria-hidden="true" className="size-[var(--size-icon-menu)]" />
      <span className="shell-back-label">{staffCopy.back}</span>
    </button>
  );
}
