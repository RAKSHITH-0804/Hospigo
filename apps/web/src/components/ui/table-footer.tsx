import type { ReactNode } from 'react';

/** Under a table: "Showing 10 of 24 visits" at the left, the pager at the right. */
export function TableFooter({ summary, children }: { summary?: string; children?: ReactNode }) {
  return (
    <div className="ui-table-footer">
      {summary ? <p>{summary}</p> : <span />}
      {children}
    </div>
  );
}
