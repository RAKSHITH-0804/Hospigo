import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { BillingTabs } from '@/components/billing/billing-tabs';
import {
  billingAccess,
  billingNotice,
  billingTabs,
  opdRefundsOutsideBilling,
} from '@/config/billing';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';

export const metadata: Metadata = { title: staffCopy.pageTitles.billing };

/**
 * The Billing module and at least one tab (each page asks for its own again, and the API decides every call).
 * One exception passes through: with Billing off, the old refunds address sends an OPD person to their requests.
 */
export default async function BillingLayout({ children }: { children: ReactNode }) {
  const session = await requireKind('HOSPITAL');
  const modules = (session.enabledModules ?? []).map((m) => m.code);
  const tabs = billingTabs(billingAccess(session.permissions, modules));
  if (tabs.length === 0 && !opdRefundsOutsideBilling(session.permissions, modules)) {
    redirect(`${sessionConfig.homeHospital}?notice=${billingNotice(modules)}`);
  }
  return (
    <div className="billing-frame">
      <BillingTabs tabs={tabs} />
      {children}
    </div>
  );
}
