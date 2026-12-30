'use client';

export type SegmentedOption = { value: string; label: string };

/**
 * One choice of a few: `box` is a segmented control (equal buttons in one box), `chips` are separate
 * buttons. The chosen one is filled; each is a toggle button (aria-pressed).
 */
export function Segmented({
  label,
  options,
  value,
  onChange,
  variant = 'box',
  disabled,
}: {
  label: string;
  options: readonly SegmentedOption[];
  value: string;
  onChange: (value: string) => void;
  variant?: 'box' | 'chips';
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="ui-segmented" data-variant={variant}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
