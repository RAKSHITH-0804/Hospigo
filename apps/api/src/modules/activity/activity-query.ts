import { BadRequestException } from '@nestjs/common';
import {
  ACTIVITY_ACTION_TYPES,
  ACTIVITY_MODULES,
  ACTIVITY_PAGE,
  ACTIVITY_RESULTS,
} from './activity.config';

/** What a person may filter the activity log by (the same words for the hospital page and the HQ page). */
export type ActivityFilters = {
  hospital?: string;
  user?: string;
  role?: string;
  module?: string;
  type?: string;
  result?: string;
  branch?: string;
  /** Day, yyyy-mm-dd, in the hospital's own time zone. */
  from?: string;
  to?: string;
  q?: string;
};

export type ParsedActivityQuery = {
  filters: ActivityFilters;
  cursor: { at: Date; id: string } | null;
  size: number;
};

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const ROLE = /^[A-Za-z0-9_.-]{1,60}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function bad(field: string): never {
  throw new BadRequestException({ code: 'ACTIVITY_QUERY_INVALID', field });
}

function text(value: unknown): string | undefined {
  if (value === undefined || value === '') {
    return undefined;
  }
  return typeof value === 'string' ? value : undefined;
}

/**
 * Reads the filters of the address. Anything that is not exactly one of the known shapes is refused (400) with the
 * name of the field, so nothing odd ever reaches a query. The search text is plain text, at most 80 characters.
 */
export function parseActivityQuery(
  raw: Record<string, unknown>,
  allow: { hospital: boolean },
): ParsedActivityQuery {
  const filters: ActivityFilters = {};
  const pick = (key: keyof ActivityFilters, check: (v: string) => boolean, when = true): void => {
    const value = text(raw[key]);
    if (raw[key] !== undefined && raw[key] !== '' && value === undefined) {
      bad(key);
    }
    if (value === undefined || !when) {
      return;
    }
    if (!check(value)) {
      bad(key);
    }
    filters[key] = value;
  };
  pick('hospital', (v) => ID.test(v), allow.hospital);
  pick('user', (v) => ID.test(v));
  pick('role', (v) => ROLE.test(v));
  pick('module', (v) => (ACTIVITY_MODULES as readonly string[]).includes(v));
  pick('type', (v) => (ACTIVITY_ACTION_TYPES as readonly string[]).includes(v));
  pick('result', (v) => (ACTIVITY_RESULTS as readonly string[]).includes(v));
  pick('branch', (v) => ID.test(v), !allow.hospital);
  pick('from', (v) => DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)));
  pick('to', (v) => DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)));
  pick('q', (v) => v.trim().length <= ACTIVITY_PAGE.searchMax);
  if (filters.q !== undefined) {
    filters.q = filters.q.trim() || undefined;
  }
  if (filters.from && filters.to && filters.from > filters.to) {
    bad('to');
  }

  let size: number = ACTIVITY_PAGE.size;
  if (raw.size !== undefined && raw.size !== '') {
    const n = Number(raw.size);
    if (!Number.isInteger(n) || n < 1 || n > ACTIVITY_PAGE.maxSize) {
      bad('size');
    }
    size = n;
  }
  return { filters, cursor: parseCursor(text(raw.cursor)), size };
}

export function encodeCursor(at: Date, id: string): string {
  return Buffer.from(JSON.stringify({ t: at.toISOString(), i: id })).toString('base64url');
}

function parseCursor(value: string | undefined): { at: Date; id: string } | null {
  if (!value) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as {
      t?: unknown;
      i?: unknown;
    };
    const at = typeof parsed.t === 'string' ? new Date(parsed.t) : null;
    if (!at || Number.isNaN(at.getTime()) || typeof parsed.i !== 'string' || !ID.test(parsed.i)) {
      return bad('cursor');
    }
    return { at, id: parsed.i };
  } catch {
    return bad('cursor');
  }
}

/** The instant a yyyy-mm-dd day starts in a time zone (a day of the hospital, not of the server). */
export function dayStartInZone(day: string, zone: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(guess));
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const asLocal = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return new Date(guess - (asLocal - guess));
}

export function nextDay(day: string): string {
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}
