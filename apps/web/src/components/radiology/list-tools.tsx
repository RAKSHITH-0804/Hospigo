'use client';

import { SelectField } from '@/components/ui/field';
import { SearchBox } from '@/components/ui/search-box';

/** The row above a scan list: the search at the left, "Sort by date" at the right. */
export function ListTools({
  searchLabel,
  searchPlaceholder,
  query,
  onQuery,
  sortLabel,
  newestLabel,
  oldestLabel,
  sort,
  onSort,
}: {
  searchLabel: string;
  searchPlaceholder: string;
  query: string;
  onQuery: (value: string) => void;
  sortLabel: string;
  newestLabel: string;
  oldestLabel: string;
  sort: 'asc' | 'desc';
  onSort: (sort: 'asc' | 'desc') => void;
}) {
  return (
    <div className="rad-tools">
      <SearchBox
        label={searchLabel}
        placeholder={searchPlaceholder}
        value={query}
        maxLength={60}
        onChange={(event) => onQuery(event.target.value)}
      />
      <div className="rad-inline-select">
        <SelectField
          label={sortLabel}
          value={sort}
          onChange={(event) => onSort(event.target.value === 'asc' ? 'asc' : 'desc')}
        >
          <option value="desc">{newestLabel}</option>
          <option value="asc">{oldestLabel}</option>
        </SelectField>
      </div>
    </div>
  );
}
