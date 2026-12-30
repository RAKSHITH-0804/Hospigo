import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { TableFit } from '@/components/ui/table-fit';
import { cn } from '@/lib/utils';

export type DataTableSortDirection = 'asc' | 'desc';

export type DataTableColumn<T> = {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** When set, header becomes a sort button. */
  sortable?: boolean;
  sortDirection?: DataTableSortDirection | null;
  sortAriaLabel?: string;
  onSort?: () => void;
  /** A less important column (a marker for styling only: the stacked rows of a narrow box show every column). */
  hideOnPhone?: boolean;
  /** Never wraps (a phone number, a number with a prefix). */
  nowrap?: boolean;
  /** Numbers and money sit at the right edge, heading and cells alike. */
  align?: 'end';
  /** In the card layout of a phone, say the column name before the value (a bare amount says nothing). */
  labelOnPhone?: boolean;
};

/**
 * When a table stacks if the page does not say: by how many columns it has. Every table stacks in a narrow box; none
 * scrolls sideways.
 */
function tierFor(columnCount: number): 'tight' | 'snug' | 'medium' | 'wide' {
  if (columnCount <= 3) return 'tight';
  if (columnCount === 4) return 'snug';
  return columnCount === 5 ? 'medium' : 'wide';
}

export function DataTable<T extends { id: string }>({
  columns,
  rows,
  caption,
  ariaLabel,
  selectedId,
  onRowSelect,
  stackOnPhone,
  cardsWhenNarrow,
  stacksBelow,
  rowDetail,
}: {
  columns: DataTableColumn<T>[];
  rows: T[];
  caption?: string;
  ariaLabel?: string;
  selectedId?: string;
  onRowSelect?: (id: string) => void;
  /** On a phone each row becomes a small card (for tables that are not sorted by header). */
  stackOnPhone?: boolean;
  /**
   * For a table of short facts and a row of buttons (Vitals fields): when the table's OWN box is narrow (a phone, or a
   * tablet beside the Settings menu) every row becomes a card, with the facts in an aligned grid (four across, one
   * under another below 40rem) and the buttons on a line of their own. Every column shows; none is dropped.
   */
  cardsWhenNarrow?: boolean;
  /**
   * Stack the rows as on a phone when the table's OWN box is too narrow for its columns, so nothing runs off the
   * edge. Pick the smallest that is wider than the table needs: `tight` 36rem, `snug` 42rem, `medium` 45rem,
   * `wide` 54rem. Left out, the number of columns decides. `never`: a few short columns that fit a narrow card.
   */
  stacksBelow?: 'never' | 'tight' | 'snug' | 'medium' | 'wide';
  /** A full-width line under a row (an editor that would not fit in a cell); nothing when it returns null. */
  rowDetail?: (row: T) => ReactNode;
}) {
  return (
    <TableFit
      className={cn(
        'ui-table-wrap w-full',
        // the card layout of `cardsWhenNarrow` has its own width rules
        cardsWhenNarrow
          ? 'data-table-fields'
          : `table-stacks-${stacksBelow ?? tierFor(columns.length)}`,
      )}
    >
      <table
        className={cn(
          'ui-table w-full text-left',
          stackOnPhone ? 'data-table-stack' : undefined,
          cardsWhenNarrow ? 'data-table-fields-table' : undefined,
        )}
        aria-label={ariaLabel}
      >
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((col) => {
              const ariaSort =
                col.sortable && col.sortDirection
                  ? col.sortDirection === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : col.sortable
                    ? 'none'
                    : undefined;
              return (
                <th
                  key={col.id}
                  scope="col"
                  aria-sort={ariaSort}
                  className={cn(
                    'border-b border-[var(--row-divider)] px-[var(--space-table-x)] py-[var(--space-table-y)] type-label font-semibold text-foreground',
                    col.hideOnPhone ? 'data-table-hide-phone' : undefined,
                    col.align === 'end' ? 'data-table-end' : undefined,
                  )}
                >
                  {col.sortable ? (
                    <button
                      type="button"
                      className="data-table-sort inline-flex items-center gap-[var(--space-1)]"
                      aria-label={col.sortAriaLabel ?? col.header}
                      onClick={col.onSort}
                    >
                      <span>{col.header}</span>
                      {col.sortDirection === 'asc' ? (
                        <ArrowUp aria-hidden="true" className="size-[var(--size-icon-menu)]" />
                      ) : col.sortDirection === 'desc' ? (
                        <ArrowDown aria-hidden="true" className="size-[var(--size-icon-menu)]" />
                      ) : (
                        <ArrowUpDown aria-hidden="true" className="size-[var(--size-icon-menu)]" />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const selected = selectedId === row.id;
            const detail = rowDetail?.(row);
            const main = (
              <tr
                aria-selected={selected || undefined}
                className={cn(
                  'border-b border-[var(--row-divider)]',
                  selected ? 'bg-accent' : undefined,
                  onRowSelect ? 'cursor-pointer' : undefined,
                )}
                onClick={onRowSelect ? () => onRowSelect(row.id) : undefined}
              >
                {columns.map((col) => (
                  <td
                    key={col.id}
                    data-label={col.header || undefined}
                    className={cn(
                      'px-[var(--space-table-x)] py-[var(--space-table-y)] type-label text-foreground',
                      col.hideOnPhone ? 'data-table-hide-phone' : undefined,
                      col.nowrap ? 'data-table-nowrap' : undefined,
                      col.labelOnPhone ? 'data-table-label' : undefined,
                      col.align === 'end' ? 'data-table-end' : undefined,
                    )}
                  >
                    {col.cell(row)}
                  </td>
                ))}
              </tr>
            );
            return (
              <Fragment key={row.id}>
                {main}
                {detail ? (
                  <tr className="data-table-detail">
                    <td colSpan={columns.length}>{detail}</td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </TableFit>
  );
}
