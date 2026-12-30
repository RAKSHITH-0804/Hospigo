'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PendingBadge } from '@/components/opd/pending-approvals';
import { billingTabHref, type BillingTab } from '@/config/billing';
import { staffCopy } from '@/config/staff-copy';

/** The Billing sections a person may open, as plain links. Not shown when there is only the one already open. */
export function BillingTabs({ tabs }: { tabs: readonly BillingTab[] }) {
  const pathname = (usePathname() ?? '').replace(/\/$/, '');
  if (tabs.length === 0 || (tabs.length === 1 && billingTabHref(tabs[0]!) === pathname)) {
    return null;
  }
  return (
    <nav
      aria-label={staffCopy.billingArea.nav.label}
      className="module-tabs billing-tabline no-print"
    >
      {tabs.map((tab) => {
        const href = billingTabHref(tab);
        const current = pathname === href;
        return (
          <Link key={tab} href={href} aria-current={current ? 'page' : undefined}>
            {tab === 'dues' ? staffCopy.billingArea.nav.duesTab : staffCopy.billingArea.tabs[tab]}
            {tab === 'refunds' ? <PendingBadge /> : null}
          </Link>
        );
      })}
    </nav>
  );
}
