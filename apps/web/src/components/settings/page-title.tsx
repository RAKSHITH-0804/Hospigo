'use client';

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ElementType,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

/**
 * The title of the Settings page that is open (its one h1). A card heading inside the page that says the
 * same thing is not shown a second time: it stays in the page for screen readers only, so the structure and
 * the card names stay the same while the screen shows the title once.
 */
const PageTitleContext = createContext<string | null>(null);
/** The line the page header already says under its title. */
const PageDescriptionContext = createContext<string | undefined>(undefined);

export function PageTitleProvider({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <PageTitleContext.Provider value={title}>
      <PageDescriptionContext.Provider value={description}>
        {children}
      </PageDescriptionContext.Provider>
    </PageTitleContext.Provider>
  );
}

/** The one-line description of a block; not said again when it is the page's own subtitle. */
export function BlockDescription({ children }: { children: string }) {
  const told = useContext(PageDescriptionContext);
  if (!children || told === children) return null;
  return <p className="type-label text-muted-foreground">{children}</p>;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The main action of a page (Add ...): it sits at the right of the page title, as in the approved design.
 * Without a page header around (the screen drawn alone) it stays where it is written.
 */
export function HeaderActions({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<Element | null>(null);
  useEffect(() => setSlot(document.querySelector('[data-settings-actions]')), []);
  return slot ? createPortal(children, slot) : <div className="settings-actions">{children}</div>;
}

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
  // the page's own h1 is read once it is drawn: outside Settings there is no context
  const [repeatsH1, setRepeatsH1] = useState(false);
  useEffect(() => {
    if (Tag === 'h1') return;
    const h1 = document.querySelector('h1')?.textContent;
    setRepeatsH1(Boolean(h1) && same(h1!, children));
  }, [Tag, children]);
  const repeated = (pageTitle !== null && same(pageTitle, children)) || repeatsH1;
  return (
    <Tag className={cn(className, repeated && 'visually-hidden')} {...rest}>
      {children}
    </Tag>
  );
}
