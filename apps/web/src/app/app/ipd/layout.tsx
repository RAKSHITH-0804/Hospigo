import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { hasIpdPermission } from '@/config/modules/ipd';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireModule } from '@/lib/auth/module-guard';

export const metadata: Metadata = { title: staffCopy.pageTitles.ipd };

/** Module switch first, then at least one Inpatient permission (the API still decides every call). */
export default async function IpdLayout({ children }: { children: ReactNode }) {
  const session = await requireModule('IPD');
  if (!hasIpdPermission(session.permissions)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  return children;
}
