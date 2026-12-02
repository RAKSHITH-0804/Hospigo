'use client';

import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type TabItem = { value: string; label: string };

/** The ids that tie a tab to its panel: pass the same `idBase` to Tabs and to each TabPanel. */
const tabId = (idBase: string, value: string) => `${idBase}-tab-${value}`;
const panelId = (idBase: string, value: string) => `${idBase}-panel-${value}`;

export function Tabs({
  items,
  value,
  onChange,
  className,
  idBase,
}: {
  items: TabItem[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
  /** Needed to link each tab to its TabPanel (aria-controls and aria-labelledby). */
  idBase?: string;
}) {
  const generated = useId();
  const baseId = idBase ?? generated;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = items.findIndex((item) => item.value === value);
    if (index < 0) {
      return;
    }
    let next = index;
    if (event.key === 'ArrowRight') {
      next = (index + 1) % items.length;
    } else if (event.key === 'ArrowLeft') {
      next = (index - 1 + items.length) % items.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = items.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    onChange(items[next]!.value);
  }

  return (
    <div role="tablist" className={cn('kit-tablist', className)} onKeyDown={onKeyDown}>
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            id={tabId(baseId, item.value)}
            aria-controls={idBase ? panelId(idBase, item.value) : undefined}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className="kit-tab"
            onClick={() => onChange(item.value)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({
  when,
  value,
  children,
  idBase,
}: {
  when: string;
  value: string;
  children: ReactNode;
  idBase?: string;
}) {
  if (when !== value) {
    return null;
  }
  return (
    <div
      role="tabpanel"
      id={idBase ? panelId(idBase, when) : undefined}
      aria-labelledby={idBase ? tabId(idBase, when) : undefined}
    >
      {children}
    </div>
  );
}
