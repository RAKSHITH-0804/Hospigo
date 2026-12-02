'use client';

import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';

const MASK_CHAR = '•';
const MASK_MAX = 16;

/**
 * Shows a one-time secret (a temporary password). It lives only in the props of this component: it is
 * hidden until the person chooses Show, never written to storage, a URL or the console, and never put
 * in a live region (a screen reader reads it only when the person moves to it). Copy puts it on the
 * clipboard and says "Copied" without repeating the value.
 */
export function SecretField({
  label,
  value,
  showLabel = staffCopy.kit.show,
  hideLabel = staffCopy.kit.hide,
  copyLabel = staffCopy.kit.copy,
  copiedLabel = staffCopy.kit.copied,
}: {
  label: string;
  value: string;
  showLabel?: string;
  hideLabel?: string;
  copyLabel?: string;
  copiedLabel?: string;
}) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="kit-secret">
      <span className="type-label-strong">{label}</span>
      <div className="kit-secret-row">
        <span className="kit-secret-value" role="textbox" aria-readonly="true" aria-label={label}>
          {shown ? value : MASK_CHAR.repeat(Math.min(value.length, MASK_MAX))}
        </span>
        <Button
          type="button"
          variant="outline"
          aria-pressed={shown}
          onClick={() => setShown(!shown)}
        >
          {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          {shown ? hideLabel : showLabel}
        </Button>
        <Button type="button" variant="outline" onClick={() => void copy()}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copyLabel}
        </Button>
      </div>
      <span className="sr-only" role="status">
        {copied ? copiedLabel : ''}
      </span>
    </div>
  );
}
