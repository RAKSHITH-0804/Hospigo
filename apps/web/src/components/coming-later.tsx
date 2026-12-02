import { Hourglass } from 'lucide-react';
import { EmptyState } from '@/components/states/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { staffCopy } from '@/config/staff-copy';

/** A screen that is not built yet: the title and one honest line, no numbers and no sample data. */
export function ComingLater({ title }: { title: string }) {
  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={title} />
      <EmptyState title={staffCopy.comingLater} icon={<Hourglass className="size-5" />} />
    </div>
  );
}
