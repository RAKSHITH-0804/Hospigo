import { SideSkeleton, TilesSkeleton } from '@/components/ipd/ipd-ui';
import { PageSkeleton } from '@/components/states/skeletons';

export default function Loading() {
  return (
    <PageSkeleton>
      <TilesSkeleton count={4} />
      <SideSkeleton rows={6} />
    </PageSkeleton>
  );
}
