import Link from 'next/link';
import { staffCopy } from '@/config/staff-copy';

export type Crumb = { label: string; href?: string };

/** Where the person is: links for the parents, plain text for the current page (aria-current). */
export function Breadcrumb({
  items,
  label = staffCopy.kit.breadcrumbLabel,
}: {
  items: readonly Crumb[];
  label?: string;
}) {
  return (
    <nav aria-label={label} className="kit-breadcrumb no-print">
      <ol>
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`}>
              {item.href && !last ? (
                <Link href={item.href}>{item.label}</Link>
              ) : (
                <span aria-current={last ? 'page' : undefined}>{item.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
