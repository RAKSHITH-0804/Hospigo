'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PendingBadge } from '@/components/opd/pending-approvals';
import { buttonVariants } from '@/components/ui/button';
import { billingTabHref, type BillingTab } from '@/config/billing';
import { staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';

/** The Billing sections a person may open, as plain links. Not shown when there is only the one already open. */
export function BillingTabs({ tabs }: { tabs: readonly BillingTab[] }) {
  const pathname = (usePathname() ?? '').replace(/\/$/, '');
  if (tabs.length === 0 || (tabs.length === 1 && billingTabHref(tabs[0]!) === pathname)) {
    return null;
  }
  return (
    <nav
      aria-label={staffCopy.billingArea.nav.label}
      className="module-tabs no-print flex flex-wrap gap-[var(--space-2)] pb-[var(--space-3)]"
    >
      {tabs.map((tab) => {
        const href = billingTabHref(tab);
        const current = pathname === href;
        return (
          <Link
            key={tab}
            href={href}
            aria-current={current ? 'page' : undefined}
            className={cn(
              buttonVariants({ variant: current ? 'default' : 'outline' }),
              'touch-target',
            )}
          >
            {staffCopy.billingArea.tabs[tab]}
            {tab === 'refunds' ? <PendingBadge /> : null}
          </Link>
        );
      })}
    </nav>
  );
}
