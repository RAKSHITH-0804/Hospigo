'use client';

import { Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { Panel } from '@/components/ui/panel';
import { SearchBox } from '@/components/ui/search-box';
import { TwoLine } from '@/components/ui/two-line';
import { staffCopy, formatRoleLabel } from '@/config/staff-copy';
import { fetchActivityPage } from '@/lib/activity/client';
import { routeSentence } from '@/lib/activity/wording';
import type {
  ActivityFiltersPayload,
  ActivityItem,
  ActivityPage,
  ActivityQuery,
} from '@/lib/activity/types';
import { formatDateAndTime } from '@/lib/format-datetime';
import { errorMessageFor } from '@/lib/patients/client';

const copy = staffCopy.activity;
const SEARCH_DELAY_MS = 300;

/** "PHARMACY_BILL_PRINT" as "Pharmacy bill print", for an action with no words of its own. */
function humanAction(action: string): string {
  const known = copy.actions[action];
  if (known) {
    return known;
  }
  const words = action.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What happened, in words. A sentence about a request says it all; the kind under it would mislead. */
function ActionCell({ item }: { item: ActivityItem }) {
  const sentence = routeSentence(item);
  if (sentence) return <TwoLine primary={sentence} />;
  return (
    <TwoLine
      primary={humanAction(item.action)}
      secondary={
        item.result === 'FAILURE'
          ? null
          : ((item.note ? copy.notes[item.note] : undefined) ??
            copy.actionTypes[item.actionType] ??
            item.actionType)
      }
    />
  );
}

function roleText(codes: string | null): string {
  if (!codes) {
    return '';
  }
  return codes
    .split(',')
    .map((c) => formatRoleLabel(c.trim()))
    .join(', ');
}

/**
 * The activity log, for the hospital's Super Admin and Admin and for HQ (one component, two data sources).
 * The first page arrives with the page; filters and "older lines" ask the web server for more. The HQ view
 * has no Record column at all: HQ never receives a UHID or a bill number.
 */
export function ActivityLogView({
  variant,
  endpoint,
  initialPage,
  filtersData,
  detail,
}: {
  variant: 'hospital' | 'hq';
  endpoint: string;
  initialPage: ActivityPage;
  filtersData: ActivityFiltersPayload;
  /** What is logged and who sees it, said once under the lines. */
  detail?: string;
}) {
  const [query, setQuery] = useState<ActivityQuery>({});
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<ActivityItem[]>(initialPage.items);
  const [next, setNext] = useState<string | null>(initialPage.nextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef(true);
  const run = useRef(0);

  const load = useCallback(
    async (filters: ActivityQuery, cursor: string | null) => {
      const ticket = ++run.current;
      setLoading(true);
      setError(null);
      const result = await fetchActivityPage(endpoint, cursor ? { ...filters, cursor } : filters);
      if (ticket !== run.current) {
        return;
      }
      setLoading(false);
      if (!result.ok) {
        setError(result.status === 400 ? copy.invalid : errorMessageFor(result.code));
        return;
      }
      setRows((current) => (cursor ? [...current, ...result.data.items] : result.data.items));
      setNext(result.data.nextCursor);
    },
    [endpoint],
  );

  // a changed filter starts again from the newest line; the first render uses the page that came with the screen
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return undefined;
    }
    const timer = setTimeout(
      () => void load({ ...query, q: search || undefined }, null),
      SEARCH_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [query, search, load]);

  const set = (key: keyof ActivityQuery) => (value: string) =>
    setQuery((current) => ({ ...current, [key]: value || undefined }));
  const filtered = Object.values(query).some(Boolean) || search !== '';

  const columns: DataTableColumn<ActivityItem>[] = [
    {
      id: 'when',
      header: copy.columns.when,
      nowrap: true,
      cell: (r) => formatDateAndTime(r.at),
    },
    {
      id: 'who',
      header: copy.columns.who,
      cell: (r) => (
        <div className="flex flex-col">
          <span className="type-label-strong">{r.actorName ?? copy.unknownPerson}</span>
          <span className="type-small text-muted-foreground">{roleText(r.actorRole)}</span>
        </div>
      ),
    },
    ...(variant === 'hq'
      ? [
          {
            id: 'hospital',
            header: copy.columns.hospital,
            hideOnPhone: true,
            cell: (r: ActivityItem) => r.hospital ?? copy.hqPerson,
          },
        ]
      : [
          {
            id: 'branch',
            header: copy.columns.branch,
            hideOnPhone: true,
            cell: (r: ActivityItem) => r.branch ?? '',
          },
        ]),
    {
      id: 'module',
      header: copy.columns.module,
      hideOnPhone: true,
      cell: (r) => (r.module ? (copy.modules[r.module] ?? r.module) : ''),
    },
    {
      id: 'action',
      header: copy.columns.action,
      cell: (r) => <ActionCell item={r} />,
    },
    ...(variant === 'hospital'
      ? [
          {
            id: 'record',
            header: copy.columns.record,
            nowrap: true,
            cell: (r: ActivityItem) => r.entityLabel ?? '',
          },
        ]
      : []),
    {
      id: 'result',
      header: copy.columns.result,
      nowrap: true,
      cell: (r) =>
        r.result === 'FAILURE' ? (
          // "Refused" or "Failed" for the reader; the status number stays on hover for support
          <Badge
            variant="danger"
            title={r.statusCode === 403 ? copy.refusedTip : String(r.statusCode ?? '')}
          >
            {(r.statusCode ?? 500) < 500 ? copy.refusedResult : copy.results.FAILURE}
          </Badge>
        ) : (
          <Badge variant="success">{copy.results.SUCCESS}</Badge>
        ),
    },
  ];

  return (
    <Panel
      table
      className="activity-panel"
      title={variant === 'hq' ? copy.hqPanelTitle : copy.panelTitle}
      action={
        <div className="activity-tools">
          {filtered ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setQuery({});
                setSearch('');
              }}
            >
              {copy.clear}
            </Button>
          ) : null}
          <SearchBox
            label={copy.search}
            placeholder={variant === 'hq' ? copy.searchPlaceholderHq : copy.searchPlaceholder}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      }
    >
      <section className="activity-filters" aria-label={copy.filtersLabel}>
        {variant === 'hq' && filtersData.hospitals ? (
          <SelectField
            label={copy.hospital}
            value={query.hospital ?? ''}
            onChange={(event) => set('hospital')(event.target.value)}
          >
            <option value="">{copy.all}</option>
            {filtersData.hospitals.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </SelectField>
        ) : null}
        {variant === 'hospital' && (filtersData.branches?.length ?? 0) > 1 ? (
          <SelectField
            label={copy.branch}
            value={query.branch ?? ''}
            onChange={(event) => set('branch')(event.target.value)}
          >
            <option value="">{copy.all}</option>
            {filtersData.branches!.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectField>
        ) : null}
        {variant === 'hq' ? (
          <InputField
            label={copy.user}
            value={query.user ?? ''}
            onChange={(event) => set('user')(event.target.value)}
          />
        ) : (
          <SelectField
            label={copy.user}
            value={query.user ?? ''}
            onChange={(event) => set('user')(event.target.value)}
          >
            <option value="">{copy.all}</option>
            {filtersData.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </SelectField>
        )}
        <SelectField
          label={copy.role}
          value={query.role ?? ''}
          onChange={(event) => set('role')(event.target.value)}
        >
          <option value="">{copy.all}</option>
          {filtersData.roles.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={copy.module}
          value={query.module ?? ''}
          onChange={(event) => set('module')(event.target.value)}
        >
          <option value="">{copy.all}</option>
          {filtersData.modules.map((m) => (
            <option key={m} value={m}>
              {copy.modules[m] ?? m}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={copy.type}
          value={query.type ?? ''}
          onChange={(event) => set('type')(event.target.value)}
        >
          <option value="">{copy.all}</option>
          {filtersData.actionTypes.map((t) => (
            <option key={t} value={t}>
              {copy.actionTypes[t] ?? t}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={copy.result}
          value={query.result ?? ''}
          onChange={(event) => set('result')(event.target.value)}
        >
          <option value="">{copy.all}</option>
          {filtersData.results.map((r) => (
            <option key={r} value={r}>
              {copy.results[r] ?? r}
            </option>
          ))}
        </SelectField>
        <InputField
          label={copy.from}
          type="date"
          value={query.from ?? ''}
          onChange={(event) => set('from')(event.target.value)}
        />
        <InputField
          label={copy.to}
          type="date"
          value={query.to ?? ''}
          onChange={(event) => set('to')(event.target.value)}
        />
      </section>

      {error ? (
        <p role="alert" className="type-label text-destructive">
          {error}
        </p>
      ) : null}
      <DataTable<ActivityItem>
        caption={copy.title}
        rows={rows}
        columns={columns}
        stackOnPhone
        stacksBelow="medium"
      />
      {rows.length === 0 && !loading ? (
        <div className="activity-empty">
          <Search aria-hidden="true" />
          <p role="status">{filtered ? copy.empty : copy.emptyAll}</p>
        </div>
      ) : null}
      <div className="activity-foot">
        <span role="status">
          {loading ? copy.loading : copy.shown.replace('{n}', String(rows.length))}
        </span>
        {next ? (
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => void load({ ...query, q: search || undefined }, next)}
          >
            {copy.older}
          </Button>
        ) : null}
      </div>
      {variant === 'hospital' && detail ? <p className="activity-detail">{detail}</p> : null}
    </Panel>
  );
}
