'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { buttonVariants } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';

export type IpdTabItem = { href: string; label: string };

/** The Inpatient sections a person may open, as plain links. Hidden on detail pages. */
export function IpdTabs({ items }: { items: IpdTabItem[] }) {
  const pathname = (usePathname() ?? '').replace(/\/$/, '');
  if (items.length < 2 || !items.some((i) => i.href === pathname)) {
    return null;
  }
  return (
    <nav
      aria-label={staffCopy.ipd.tabs.label}
      className="module-tabs flex flex-wrap gap-[var(--space-2)] pb-[var(--space-3)]"
    >
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={pathname === item.href ? 'page' : undefined}
          className={cn(
            buttonVariants({ variant: pathname === item.href ? 'default' : 'outline' }),
            'touch-target',
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
