import Link from 'next/link';
import type { ReactNode } from 'react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type ActionTile = {
  key: string;
  label: string;
  href: string;
  icon?: ReactNode;
};

/**
 * Big buttons that start work. `grid` (dashboard): four to a row, eight when very wide, two on a
 * phone, the first one filled. `row` (a module's own shortcuts): content width, wrapping.
 */
export function ActionTiles({
  items,
  variant = 'grid',
  plain = false,
}: {
  items: readonly ActionTile[];
  variant?: 'grid' | 'row';
  /** No filled first button: the page already has its one primary action in the header. */
  plain?: boolean;
}) {
  return (
    <div className="ui-tiles-wrap">
      <div className="ui-tiles" data-variant={variant}>
        {items.map((item, i) => (
          <Link
            key={item.key}
            href={item.href}
            className={cn(
              buttonVariants({ variant: i === 0 && !plain ? 'default' : 'outline' }),
              'ui-tile',
            )}
          >
            {item.icon}
            <span>{item.label}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
