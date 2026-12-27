'use client';

export type FilterItem = { value: string; label: string; count?: number };

/**
 * The tabs above a list (All, Waiting, Completed ...), each with its count in a small chip. Each is a
 * toggle button (aria-pressed); exactly one is chosen.
 */
export function FilterTabs({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: readonly FilterItem[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="kit-filters">
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          className="kit-filter"
          aria-pressed={item.value === value}
          onClick={() => onChange(item.value)}
        >
          {item.label}
          {item.count !== undefined ? (
            <>
              {' '}
              <span className="kit-filter-count">{item.count}</span>
            </>
          ) : null}
        </button>
      ))}
    </div>
  );
}
