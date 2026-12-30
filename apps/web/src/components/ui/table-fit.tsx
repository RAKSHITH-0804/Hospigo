'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The box of a table that must never scroll sideways. The style sheet stacks the rows when the box is narrower than the
 * table's tier (a container query, so the first paint is already right); this adds the check the style sheet cannot
 * make: long content that is still wider than the box. It then sets `is-stacked`, until the box is wide enough again.
 */
export function TableFit({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // the width the content needed when it did not fit; 0 while it fits
  const [needed, setNeeded] = useState(0);

  useEffect(() => {
    const box = ref.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const content = box.firstElementChild;
      const width = Math.max(box.scrollWidth, content?.scrollWidth ?? 0);
      setNeeded((before) => {
        if (before > 0) return box.clientWidth >= before ? 0 : before;
        // one unit of rounding is not an overflow
        return box.clientWidth > 0 && width > box.clientWidth + 1 ? width : 0;
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={cn(className, needed > 0 && 'is-stacked')}>
      {children}
    </div>
  );
}
