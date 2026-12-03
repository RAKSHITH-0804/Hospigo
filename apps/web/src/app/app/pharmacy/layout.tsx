import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { hasPharmacyPermission } from '@/config/modules/pharmacy';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireModule } from '@/lib/auth/module-guard';

export const metadata: Metadata = { title: staffCopy.pageTitles.pharmacy };

/** Module switch first, then at least one Pharmacy permission (the API still decides every call). */
export default async function PharmacyLayout({ children }: { children: ReactNode }) {
  const session = await requireModule('PHARMACY');
  if (!hasPharmacyPermission(session.permissions)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  return children;
}
