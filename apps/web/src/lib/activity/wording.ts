import { staffCopy } from '@/config/staff-copy';
import type { ActivityItem } from '@/lib/activity/types';

/**
 * A line the central log wrote from the request alone says only a method and a route ("POST
 * /ipd/admissions/:id/cancel"). This turns it into a sentence: what was done or tried and, for a refused
 * one, why. The words are all in the copy file; nothing here comes from the request but fixed codes.
 */

const fillIn = (text: string, values: Record<string, string>): string =>
  text.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);

const own = <T>(map: Record<string, T>, key: string | undefined): T | undefined =>
  key !== undefined && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;

/**
 * The route a line is about: its action when it is one. A line that failed may carry a name that says it
 * happened ("Admission slip printed"), so it too is worded from what was asked.
 */
export function routeOf(item: ActivityItem): string | null {
  if (item.action.includes('/')) return item.action;
  return item.result === 'FAILURE' ? (item.route ?? null) : null;
}

/** A code that only says "something was wrong": its status says more. */
const VAGUE = /(^|_)(INVALID|CONFLICT|NOT_FOUND|FORBIDDEN|ERROR)$/;

/** "INSUFFICIENT_STOCK" as "insufficient stock", for a code with no words of its own. */
const spelled = (code: string | undefined): string | undefined =>
  code && !VAGUE.test(code) ? code.toLowerCase().replace(/_/g, ' ') : undefined;

function why(item: ActivityItem): string {
  const copy = staffCopy.activity;
  if (item.reason === 'REQUIRED') {
    const field = own(copy.fieldNames, item.field);
    if (field) return fillIn(copy.missing, { field });
  }
  // a refusal with a reason says it, also when its answer was "not allowed"
  return (
    own(copy.why, item.reason) ??
    spelled(item.reason) ??
    own(copy.why, item.errorCode) ??
    spelled(item.errorCode) ??
    own(copy.whyStatus, String(item.statusCode ?? '')) ??
    copy.whyStatus.other!
  );
}

/** [what was done, what was tried] for a route. */
function wordsOf(route: string, item: ActivityItem): readonly [string, string] {
  const copy = staffCopy.activity;
  const pair = own(copy.routes, route);
  if (pair) return pair;
  const module = own(copy.modules, item.module ?? undefined) ?? copy.unknownModule;
  const tried = own(copy.tried, route);
  if (tried) return [fillIn(copy.unchanged, { what: tried }), tried];
  if (route.startsWith('GET ')) {
    const read = fillIn(own(copy.readTried, item.actionType) ?? copy.readTried.VIEW!, { module });
    return [read, read];
  }
  return [fillIn(copy.unknownDone, { module }), fillIn(copy.unknownTried, { module })];
}

/** The sentence of a line about a route; null for a line that already has its own words. */
export function routeSentence(item: ActivityItem): string | null {
  const route = routeOf(item);
  if (!route) return null;
  const copy = staffCopy.activity;
  const [done, tried] = wordsOf(route, item);
  if (item.result !== 'FAILURE') return `${done}.`;
  const refused = (item.statusCode ?? 500) < 500;
  return fillIn(refused ? copy.refused : copy.failed, { what: tried, why: why(item) });
}
