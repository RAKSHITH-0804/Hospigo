import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { BedBoardScreen } from '@/components/ipd/bed-board';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { dayInZone, hospitalTimeZone } from '@/lib/format-datetime';
import { IPD_API, type BedBoard } from '@/lib/ipd/types';
import { formatDateOnly } from '@/lib/patients/format';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.ipd.board.title };

export default async function BedBoardPage() {
  const session = await requireKind('HOSPITAL');
  const permissions = session.permissions ?? [];
  if (!permissions.includes('ipd.board.read')) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const result = await fetchStaffOnServer<BedBoard>(IPD_API.board);
  return (
    <BedBoardScreen
      initial={result.status === 'ok' ? result.data : null}
      initialErrorCode={result.status === 'ok' ? null : serverErrorCode(result)}
      canSetup={permissions.includes('ipd.setup.write')}
      canAllot={permissions.includes('ipd.beds.allot')}
      canRead={permissions.includes('ipd.admissions.read')}
      canAdmit={permissions.includes('ipd.admissions.create')}
      subtitle={[
        session.activeBranchName,
        formatDateOnly(dayInZone(new Date(), hospitalTimeZone())),
      ]
        .filter(Boolean)
        .join(' · ')}
    />
  );
}
