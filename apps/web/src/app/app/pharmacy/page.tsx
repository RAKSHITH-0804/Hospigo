import { Pill } from 'lucide-react';
import { EmptyState } from '@/components/states/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';

const copy = staffCopy.pharmacy.home;

/**
 * Pharmacy home (step P1-0): the empty shell. The layout already checked the module switch and a
 * Pharmacy permission. Real data only, so no tiles until the stock and inbox steps exist.
 */
export default async function PharmacyPage() {
  await requireKind('HOSPITAL');
  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.title} description={copy.description} />
      <EmptyState
        title={copy.emptyTitle}
        description={copy.emptyDescription}
        icon={<Pill className="size-5" />}
      />
    </div>
  );
}
