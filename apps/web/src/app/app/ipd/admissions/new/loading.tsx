import { SideSkeleton } from '@/components/ipd/ipd-ui';
import { PageSkeleton } from '@/components/states/skeletons';

export default function Loading() {
  return (
    <PageSkeleton>
      <SideSkeleton rows={10} />
    </PageSkeleton>
  );
}
