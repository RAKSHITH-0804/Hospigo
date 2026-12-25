import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { OpdRefundsSection } from '@/components/billing/opd-refunds-section';
import {
  BILLING_MODULE,
  billingTabHref,
  OPD_REFUNDS_OUTSIDE_BILLING_HREF,
  opdRefundsOutsideBilling,
} from '@/config/billing';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { fetchOpdRefunds, queryString, type RefundSearchParams } from '@/lib/opd/refunds-server';

export const metadata: Metadata = { title: staffCopy.billingArea.refunds.opdTitle };

/**
 * OPD refund requests on a branch without the Billing module, so that nobody is left unable to decide one. With
 * Billing on they are part of Billing, and this address goes there.
 */
export default async function OpdRefundRequestsPage({
  searchParams,
}: {
  searchParams?: Promise<RefundSearchParams>;
}) {
  const session = await requireKind('HOSPITAL');
  const modules = (session.enabledModules ?? []).map((m) => m.code);
  const query = (await searchParams) ?? {};
  if (modules.includes(BILLING_MODULE)) {
    redirect(`${billingTabHref('refunds')}${queryString(query)}`);
  }
  if (!opdRefundsOutsideBilling(session.permissions, modules)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  return (
    <OpdRefundsSection
      loaded={await fetchOpdRefunds(session, query)}
      session={session}
      pageHref={OPD_REFUNDS_OUTSIDE_BILLING_HREF}
    />
  );
}
