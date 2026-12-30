import { Building2, Layers } from 'lucide-react';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';

const copy = staffCopy.allBranches;

/**
 * Phase 2.2: "All my branches" on the read and review screens (Dashboard, OPD queue, Refund requests).
 * A real button (a link that adds or removes ?branch=ALL); the API decides who may (two or more
 * branches). Changes (taking cash, starting a visit) always need one active branch.
 */
export function AllBranchesToggle({
  href,
  active,
  note = true,
  inline = false,
}: {
  href: string;
  active: boolean;
  /** False where the page says the note itself (the dashboard, under its header). */
  note?: boolean;
  /** Among the header buttons: no space under it. */
  inline?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-[var(--space-3)]',
        !inline && 'pb-[var(--space-3)]',
      )}
    >
      <Link
        href={active ? href : `${href}?branch=ALL`}
        className={cn(buttonVariants({ variant: active ? 'default' : 'outline' }), 'gap-2')}
      >
        {active ? <Building2 aria-hidden="true" /> : <Layers aria-hidden="true" />}
        {active ? copy.off : copy.on}
      </Link>
      {active && note ? (
        <span className="type-label text-muted-foreground">{copy.note}</span>
      ) : null}
    </div>
  );
}
