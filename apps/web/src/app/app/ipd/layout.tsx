import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { IpdTabs, type IpdTabItem } from '@/components/ipd/ipd-tabs';
import { hasIpdPermission } from '@/config/modules/ipd';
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
  const tabs = staffCopy.ipd.tabs;
  const items: IpdTabItem[] = [];
  if (permissions.includes('ipd.board.read')) {
    items.push({ href: '/app/ipd', label: tabs.dashboard });
    items.push({ href: '/app/ipd/beds', label: tabs.board });
  }
  if (permissions.includes('ipd.admissions.read')) {
    items.push({ href: '/app/ipd/admissions', label: tabs.admissions });
  }
  if (permissions.includes('ipd.admissions.create')) {
    items.push({ href: '/app/ipd/admissions/new', label: tabs.newAdmission });
  }
  if (permissions.includes('ipd.setup.write')) {
    items.push({ href: '/app/ipd/setup', label: tabs.setup });
  }
  return (
    <>
      <IpdTabs items={items} />
      {children}
    </>
  );
}
