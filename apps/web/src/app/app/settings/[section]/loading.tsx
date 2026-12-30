import { CardsSkeleton, PageSkeleton, SkeletonBlock } from '@/components/states/skeletons';

/** One settings page: the category navigation beside the content, as the real page draws them. */
export default function Loading() {
  return (
    <PageSkeleton>
      <div className="settings-workspace">
        <div className="settings-local">
          <SkeletonBlock className="skeleton-control" />
        </div>
        <div className="settings-content settings-content-wide">
          <CardsSkeleton count={1} />
        </div>
      </div>
    </PageSkeleton>
  );
}
