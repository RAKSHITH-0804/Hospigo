import { redirect } from 'next/navigation';
import {
  billingAccess,
  billingNotice,
  billingTabHref,
  billingTabs,
  OPD_REFUNDS_OUTSIDE_BILLING_HREF,
  opdRefundsOutsideBilling,
} from '@/config/billing';
import { sessionConfig } from '@/config/session';
import { requireKind } from '@/lib/auth/guards';

/** Billing has no page of its own: it opens the first tab this person may see. */
export default async function BillingPage() {
  const session = await requireKind('HOSPITAL');
  const modules = (session.enabledModules ?? []).map((m) => m.code);
  if (opdRefundsOutsideBilling(session.permissions, modules)) {
    redirect(OPD_REFUNDS_OUTSIDE_BILLING_HREF);
  }
  const [first] = billingTabs(billingAccess(session.permissions, modules));
  redirect(
    first
      ? billingTabHref(first)
      : `${sessionConfig.homeHospital}?notice=${billingNotice(modules)}`,
  );
}
