import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ComingLater } from '@/components/coming-later';
import { IpdDashboard } from '@/components/ipd/ipd-dashboard';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { dayInZone, hospitalTimeZone } from '@/lib/format-datetime';
import { IPD_API, type IpdCounts, type Rooms } from '@/lib/ipd/types';
import { IPD_SETUP_HREF } from '@/lib/ipd/routes';
import { formatDateOnly } from '@/lib/patients/format';
import { fetchStaffOnServer } from '@/lib/patients/server';

export const metadata: Metadata = { title: staffCopy.ipd.dashboard.title };

/** The IPD dashboard for people who see the bed board; others go to their first page. */
export default async function IpdPage() {
  const session = await requireKind('HOSPITAL');
  const permissions = session.permissions ?? [];
  if (!permissions.includes('ipd.board.read')) {
    if (permissions.includes('ipd.admissions.read')) redirect('/app/ipd/admissions');
    if (permissions.includes('ipd.refunds.approve')) redirect('/app/ipd/refunds');
    if (permissions.includes('ipd.tally.sign')) redirect('/app/ipd/tally');
    if (permissions.includes('ipd.setup.write')) redirect(IPD_SETUP_HREF);
    if (permissions.includes('ipd.discounts.approve')) redirect('/app/ipd/refunds');
    return <ComingLater title={staffCopy.pageTitles.ipd} />;
  }
  // occupancy by category needs the rooms list, which the API gives to admissions readers and allotters only
  const mayReadRooms =
    permissions.includes('ipd.admissions.read') || permissions.includes('ipd.beds.allot');
  const [counts, rooms] = await Promise.all([
    fetchStaffOnServer<IpdCounts>(IPD_API.dashboard),
    mayReadRooms ? fetchStaffOnServer<Rooms>(IPD_API.rooms) : null,
  ]);
  return (
    <IpdDashboard
      counts={counts.status === 'ok' ? counts.data : null}
      rooms={rooms?.status === 'ok' ? rooms.data : null}
      roomsFailed={rooms !== null && rooms.status !== 'ok'}
      subtitle={[
        session.activeBranchName,
        formatDateOnly(dayInZone(new Date(), hospitalTimeZone())),
      ]
        .filter(Boolean)
        .join(' · ')}
      canAdmit={permissions.includes('ipd.admissions.create')}
      canReadAdmissions={permissions.includes('ipd.admissions.read')}
    />
  );
}
