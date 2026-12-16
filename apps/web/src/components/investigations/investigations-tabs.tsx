import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import {
  INVESTIGATIONS_HREF,
  type InvestigationsAccess,
  type InvestigationsTab,
} from '@/config/investigations';
import { staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';

const copy = staffCopy.investigations.tabs;

/** The sections of the Investigations page a person may open, as plain links (shown only when there are two or more). */
export function InvestigationsTabs({
  access,
  active,
}: {
  access: InvestigationsAccess;
  active: InvestigationsTab;
}) {
  const items: Array<{ tab: InvestigationsTab; label: string }> = [];
  if (access.bill) {
    items.push({ tab: 'bill', label: copy.bill });
  }
  if (access.receipts) {
    items.push({ tab: 'receipts', label: copy.receipts });
  }
  if (access.status) {
    items.push({ tab: 'status', label: copy.status });
  }
  if (items.length < 2) {
    return null;
  }
  return (
    <nav
      aria-label={copy.label}
      className="flex flex-wrap gap-[var(--space-2)] pb-[var(--space-3)]"
    >
      {items.map((item) => (
        <Link
          key={item.tab}
          href={
            item.tab === 'bill' ? INVESTIGATIONS_HREF : `${INVESTIGATIONS_HREF}?tab=${item.tab}`
          }
          aria-current={active === item.tab ? 'page' : undefined}
          className={cn(
            buttonVariants({ variant: active === item.tab ? 'default' : 'outline' }),
            'touch-target',
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
