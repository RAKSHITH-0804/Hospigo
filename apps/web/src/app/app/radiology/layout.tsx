import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { hasRadiologyPermission } from '@/config/radiology-permissions';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireModule } from '@/lib/auth/module-guard';

export const metadata: Metadata = { title: staffCopy.radiology.pageTitles.home };

/** Module switch first, then at least one Radiology permission (the API still decides every call). */
export default async function RadiologyLayout({ children }: { children: ReactNode }) {
  const session = await requireModule('RADIOLOGY');
  if (!hasRadiologyPermission(session.permissions)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  return children;
}
