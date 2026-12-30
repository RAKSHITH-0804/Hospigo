import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SettingsHub } from '@/components/settings/settings-hub';
import { sessionConfig } from '@/config/session';
import { categorizeSettingsSections, openableSettingsSections } from '@/config/settings-sections';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';

export const metadata: Metadata = { title: staffCopy.pageTitles.settings };

/**
 * /app/settings: the hub. One card per category this person has a page in; without any page the usual no-permission
 * redirect to the staff home.
 */
export default async function SettingsIndexPage() {
  const session = await requireKind('HOSPITAL');
  const categories = categorizeSettingsSections(
    openableSettingsSections(session.permissions, {
      canSwitchBranch: (session.hospitalWide ?? session.canSwitchBranch) === true,
      enabledModules: (session.enabledModules ?? []).map((m) => m.code),
    }),
  );
  if (categories.length === 0) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  return <SettingsHub categories={categories} />;
}
