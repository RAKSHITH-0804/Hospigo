import { redirect } from 'next/navigation';
import { billingAccess, billingTabHref, billingTabs } from '@/config/billing';
import { sessionConfig } from '@/config/session';
import { requireKind } from '@/lib/auth/guards';

/** Billing has no page of its own: it opens the first tab this person may see. */
export default async function BillingPage() {
  const session = await requireKind('HOSPITAL');
  const [first] = billingTabs(
    billingAccess(
      session.permissions,
      (session.enabledModules ?? []).map((m) => m.code),
    ),
  );
  redirect(first ? billingTabHref(first) : `${sessionConfig.homeHospital}?notice=no-permission`);
}
