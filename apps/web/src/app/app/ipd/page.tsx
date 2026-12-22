import { redirect } from 'next/navigation';
import { ComingLater } from '@/components/coming-later';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';

export default async function IpdPage() {
  const permissions = (await requireKind('HOSPITAL')).permissions ?? [];
  if (permissions.includes('ipd.board.read')) redirect('/app/ipd/beds');
  if (permissions.includes('ipd.setup.write')) redirect('/app/ipd/setup');
  return <ComingLater title={staffCopy.pageTitles.ipd} />;
}
