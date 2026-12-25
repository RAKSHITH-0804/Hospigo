import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { BillingTabs } from '@/components/billing/billing-tabs';
import { billingAccess, billingTabs } from '@/config/billing';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';

export const metadata: Metadata = { title: staffCopy.pageTitles.billing };

/** At least one Billing tab (each page asks for its own again, and the API decides every call). */
export default async function BillingLayout({ children }: { children: ReactNode }) {
  const session = await requireKind('HOSPITAL');
  const tabs = billingTabs(
    billingAccess(
      session.permissions,
      (session.enabledModules ?? []).map((m) => m.code),
    ),
  );
  if (tabs.length === 0) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  return (
    <>
      <BillingTabs tabs={tabs} />
      {children}
    </>
  );
}
