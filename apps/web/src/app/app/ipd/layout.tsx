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
  if (permissions.includes('ipd.tally.sign')) {
    items.push({ href: '/app/ipd/tally', label: tabs.tally });
  }
  const decides = ['ipd.refunds.approve', 'ipd.setup.write', 'ipd.discounts.approve'];
  if (decides.some((code) => permissions.includes(code))) {
    items.push({ href: '/app/ipd/refunds', label: tabs.approvals });
  }
  // the dashboard, board and list carry their own "New admission" button; the tab is only for someone with none
  if (permissions.includes('ipd.admissions.create') && items.length === 0) {
    items.push({ href: '/app/ipd/admissions/new', label: tabs.newAdmission });
  }
  return (
    <>
      <IpdTabs items={items} />
      {children}
    </>
  );
}
