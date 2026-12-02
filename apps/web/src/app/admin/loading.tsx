import { CardsSkeleton, PageSkeleton } from '@/components/states/skeletons';

/** Shown at once while a page of this area streams in (pages with their own loading.tsx use that one). */
export default function Loading() {
  return (
    <PageSkeleton>
      <CardsSkeleton count={3} />
    </PageSkeleton>
  );
}
