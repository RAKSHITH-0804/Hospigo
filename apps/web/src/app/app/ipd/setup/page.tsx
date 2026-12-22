import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { IpdSetupScreen } from '@/components/ipd/ipd-setup';
import { sessionConfig } from '@/config/session';
import { SETTINGS_BASE_ROUTE } from '@/config/settings-sections';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { IPD_API, type IpdSetup } from '@/lib/ipd/types';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.ipd.setup.title };

export default async function IpdSetupPage() {
  const session = await requireKind('HOSPITAL');
  const permissions = session.permissions ?? [];
  if (!permissions.includes('ipd.setup.write')) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const result = await fetchStaffOnServer<IpdSetup>(IPD_API.setup);
  // the number series screen is for a hospital-wide Admin of a branch with OPD on: link only for them
  const mayOpenNumberSeries =
    permissions.includes('opd.settings.write') &&
    (session.hospitalWide ?? session.canSwitchBranch) === true &&
    (session.enabledModules ?? []).some((m) => m.code === 'OPD');
  return (
    <IpdSetupScreen
      initial={result.status === 'ok' ? result.data : null}
      initialErrorCode={result.status === 'ok' ? null : serverErrorCode(result)}
      numberSeriesHref={mayOpenNumberSeries ? `${SETTINGS_BASE_ROUTE}/bill-numbers` : null}
    />
  );
}
