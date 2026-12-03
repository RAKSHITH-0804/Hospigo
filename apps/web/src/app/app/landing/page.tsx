import { redirect, RedirectType } from 'next/navigation';
import { requireKind } from '@/lib/auth/guards';
import { landingPathFor } from '@/lib/auth/landing';

/**
 * Sign-in lands here and is sent on at once. It shows nothing itself. The redirect REPLACES this
 * entry in the browser history, so Back never returns to this page (and never loops).
 */
export default async function LandingPage() {
  const session = await requireKind('HOSPITAL');
  redirect(
    landingPathFor(
      session.permissions,
      (session.enabledModules ?? []).map((m) => m.code),
    ),
    RedirectType.replace,
  );
}
