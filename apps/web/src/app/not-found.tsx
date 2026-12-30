import Link from 'next/link';
import { PublicFrame } from '@/components/shell/public-frame';
import { EmptyState } from '@/components/states/empty-state';
import { buttonVariants } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { staffCopy } from '@/config/staff-copy';

/** The page for an address that does not exist: a page header and one panel, with one way out. */
export default function NotFound() {
  const copy = staffCopy.notFound;
  return (
    <PublicFrame>
      <div className="portal-page">
        <PageHeader title={copy.title} description={copy.code} icon="radiology-reports" />
        <Panel label={copy.title}>
          <EmptyState
            compact
            title={copy.description}
            action={
              <Link href="/" className={buttonVariants({ variant: 'default' })}>
                {copy.action}
              </Link>
            }
          />
        </Panel>
      </div>
    </PublicFrame>
  );
}
