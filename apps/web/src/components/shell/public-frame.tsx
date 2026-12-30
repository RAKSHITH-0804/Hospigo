import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { staffCopy } from '@/config/staff-copy';

/** The frame of the public pages (patient portal): a navy brand bar and a centred white panel. */
export function PublicFrame({ children }: { children: ReactNode }) {
  return (
    <div className="public-frame">
      <header className="public-frame-bar">
        <span className="shell-brand-mark" aria-hidden="true">
          {staffCopy.brandMark}
        </span>
        <span className="shell-brand-wordmark">{staffCopy.brand}</span>
        <ThemeToggle />
      </header>
      <div className="public-frame-body">
        <div className="public-frame-card">{children}</div>
      </div>
    </div>
  );
}
