import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { IpdTabs, type IpdTabItem } from '@/components/ipd/ipd-tabs';
import { hasIpdPermission, ipdSections } from '@/config/modules/ipd';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireModule } from '@/lib/auth/module-guard';

export const metadata: Metadata = { title: staffCopy.pageTitles.ipd };

/** Module switch first, then at least one Inpatient permission (the API still decides every call). */
export default async function IpdLayout({ children }: { children: ReactNode }) {
  const session = await requireModule('IPD');
  const permissions = session.permissions ?? [];
  if (!hasIpdPermission(permissions)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const items: IpdTabItem[] = ipdSections(permissions);
  return (
    <>
      <IpdTabs items={items} />
      {children}
    </>
  );
}
