import { CardsSkeleton, PageSkeleton, SkeletonBlock } from '@/components/states/skeletons';

/** Covers /app/administration and its sections (same frame as the real page: section list beside the content). */
export default function Loading() {
  return (
    <PageSkeleton>
      <div className="settings-layout">
        <div className="settings-nav">
          <SkeletonBlock className="skeleton-control" />
        </div>
        <div className="settings-content">
          <CardsSkeleton count={1} />
        </div>
      </div>
    </PageSkeleton>
  );
}
