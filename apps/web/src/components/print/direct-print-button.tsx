'use client';

import { Printer } from 'lucide-react';
import { useRef, useState } from 'react';
import type { VariantProps } from 'class-variance-authority';
import { Button, buttonVariants } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import { printDirect } from '@/lib/print/direct-print';
import { cn } from '@/lib/utils';

const copy = staffCopy.opd.tabs;

/**
 * Prints a document straight from a hidden frame: no page opens. If it fails, a small message shows next to the
 * button on the same page.
 */
export function DirectPrintButton({
  path,
  label,
  variant = 'outline',
  size = 'sm',
  icon = false,
  shortLabel,
}: {
  path: string;
  label: string;
  /** Fewer words on the button (a narrow row); `label` stays its accessible name. */
  shortLabel?: string;
  variant?: VariantProps<typeof buttonVariants>['variant'];
  size?: VariantProps<typeof buttonVariants>['size'];
  icon?: boolean;
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');
  const busy = useRef(false);

  async function onClick() {
    if (busy.current) {
      return;
    }
    busy.current = true;
    setState('busy');
    const result = await printDirect(path);
    busy.current = false;
    setState(result.ok ? 'idle' : 'error');
  }

  return (
    <span className="direct-print">
      <Button
        type="button"
        variant={variant}
        size={size}
        className={cn('touch-target')}
        disabled={state === 'busy'}
        aria-label={shortLabel && state !== 'busy' ? label : undefined}
        title={shortLabel ? label : undefined}
        onClick={() => void onClick()}
      >
        {icon ? <Printer aria-hidden="true" className="size-4" /> : null}
        {state === 'busy' ? copy.printing : (shortLabel ?? label)}
      </Button>
      {state === 'error' ? (
        <span role="alert" className="type-small text-destructive">
          {copy.printError}
        </span>
      ) : null}
    </span>
  );
}
