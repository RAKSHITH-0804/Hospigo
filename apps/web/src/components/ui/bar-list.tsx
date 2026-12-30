import Link from 'next/link';

export type BarItem = {
  key: string;
  label: string;
  value: number;
  /** The words at the right (left out, the number). */
  display?: string;
  href?: string;
};

/** Ranked bars: name, bar, and the count at the right. A row with `href` is a link. */
export function BarList({ items, label }: { items: readonly BarItem[]; label: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ol className="ui-bar-list" aria-label={label}>
      {items.map((item) => {
        const body = (
          <>
            <span className="ui-bar-name">{item.label}</span>
            <span className="ui-bar-track" aria-hidden="true">
              <span
                className="ui-bar-fill"
                style={{ width: `${(Math.max(0, item.value) / max) * 100}%` }}
              />
            </span>
            <strong className="ui-bar-count">{item.display ?? item.value}</strong>
          </>
        );
        return (
          <li key={item.key}>
            {item.href ? (
              <Link href={item.href} className="ui-bar-row">
                {body}
              </Link>
            ) : (
              <span className="ui-bar-row">{body}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
