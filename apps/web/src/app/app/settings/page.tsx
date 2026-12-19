import { redirect } from 'next/navigation';
import { sessionConfig } from '@/config/session';
import { firstSectionRoute } from '@/config/settings-sections';
import { requireKind } from '@/lib/auth/guards';

/**
 * /app/settings has no page of its own any more (the left list already names every section): an old link opens the
 * first section this person may use. Without any right the guard gives the usual no-permission redirect to the staff
 * home.
 */
export default async function SettingsIndexPage() {
  const session = await requireKind('HOSPITAL');
  const route = firstSectionRoute(session.permissions, {
    area: 'settings',
    canSwitchBranch: (session.hospitalWide ?? session.canSwitchBranch) === true,
    enabledModules: (session.enabledModules ?? []).map((m) => m.code),
  });
  redirect(route ?? `${sessionConfig.homeHospital}?notice=no-permission`);
}
