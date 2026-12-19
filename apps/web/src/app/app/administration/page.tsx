import { redirect } from 'next/navigation';
import { sessionConfig } from '@/config/session';
import { firstSectionRoute } from '@/config/settings-sections';
import { requireKind } from '@/lib/auth/guards';

/**
 * /app/administration has no page of its own any more (the left list already names Staff, Roles and Doctors): an old
 * link opens the first section this person may use.
 */
export default async function AdministrationIndexPage() {
  const session = await requireKind('HOSPITAL');
  const route = firstSectionRoute(session.permissions, {
    area: 'administration',
    canSwitchBranch: (session.hospitalWide ?? session.canSwitchBranch) === true,
  });
  redirect(route ?? `${sessionConfig.homeHospital}?notice=no-permission`);
}
