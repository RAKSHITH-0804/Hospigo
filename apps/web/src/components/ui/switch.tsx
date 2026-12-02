'use client';

import { staffCopy } from '@/config/staff-copy';

/**
 * An on/off switch (role switch). The words On and Off are always shown next to it, so the state is
 * never only a colour. `label` is the accessible name (for example the module and the branch).
 */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  onText = staffCopy.kit.on,
  offText = staffCopy.kit.off,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  onText?: string;
  offText?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="kit-switch"
      onClick={() => onChange(!checked)}
    >
      <span className="kit-switch-track" aria-hidden="true">
        <span className="kit-switch-thumb" />
      </span>
      <span className="kit-switch-state" aria-hidden="true">
        {checked ? onText : offText}
      </span>
    </button>
  );
}
