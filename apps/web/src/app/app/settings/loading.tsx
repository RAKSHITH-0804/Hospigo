import { CardsSkeleton, PageSkeleton } from '@/components/states/skeletons';

/** Covers the Settings hub (a settings page and Administration have their own skeletons). */
export default function Loading() {
  return (
    <PageSkeleton>
      <div className="settings-content settings-content-wide">
        <CardsSkeleton count={1} />
      </div>
    </PageSkeleton>
  );
}
