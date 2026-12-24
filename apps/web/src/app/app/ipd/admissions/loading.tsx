import { TilesSkeleton } from '@/components/ipd/ipd-ui';
import { PageSkeleton, TableSkeleton } from '@/components/states/skeletons';

export default function Loading() {
  return (
    <PageSkeleton>
      <TilesSkeleton count={3} />
      <TableSkeleton rows={10} />
    </PageSkeleton>
  );
}
