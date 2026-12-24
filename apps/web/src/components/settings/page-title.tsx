'use client';

import { createContext, useContext, type ElementType, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The title of the Settings page that is open (its one h1). A card heading inside the page that says the
 * same thing is not shown a second time: it stays in the page for screen readers only, so the structure and
 * the card names stay the same while the screen shows the title once.
 */
const PageTitleContext = createContext<string | null>(null);

export function PageTitleProvider({ title, children }: { title: string; children: ReactNode }) {
  return <PageTitleContext.Provider value={title}>{children}</PageTitleContext.Provider>;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A card heading. On a page of the same name it is visually hidden (see PageTitleProvider). */
export function CardHeading({
  as: Tag = 'h2',
  className,
  children,
  ...rest
}: {
  as?: ElementType;
  className?: string;
  children: string;
  id?: string;
}) {
  const pageTitle = useContext(PageTitleContext);
  const repeated = pageTitle !== null && same(pageTitle, children);
  return (
    <Tag className={cn(className, repeated && 'visually-hidden')} {...rest}>
      {children}
    </Tag>
  );
}
