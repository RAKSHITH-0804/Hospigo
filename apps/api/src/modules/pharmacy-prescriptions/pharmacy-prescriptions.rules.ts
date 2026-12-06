import {
  PHARMACY_RX_CONFIG as C,
  RX_LINE_STATES,
  RX_MARKABLE_STATES,
  type RxLineStatus,
  type RxStatus,
  type RxStoredState,
} from './pharmacy-prescriptions.config';
import { isoDate } from '../pharmacy-stock/engine/stock-time';

/** The pure rules of the prescription inbox: days, states, the phone mask and the search. No database. */

const DAY_MS = 86_400_000;
const dayNumber = (date: string): number => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
};

/** A date YYYY-MM-DD moved by whole days. */
export function addDays(date: string, days: number): string {
  const t = new Date((dayNumber(date) + days) * DAY_MS);
  return isoDate(t);
}

/**
 * Days left on a prescription, in hospital days. A prescription completed on day D with N valid days can be used
 * through day D+N: 0 means "expires today", 1 "expires tomorrow", a negative number means it has expired.
 */
export function expiresInDays(completedDay: string, validDays: number, today: string): number {
  return dayNumber(completedDay) + validDays - dayNumber(today);
}

/** The line as the pharmacy sees it: a pending line of an expired prescription is Expired. */
export function lineStatus(stored: RxStoredState | undefined, expired: boolean): RxLineStatus {
  const state = stored ?? 'PENDING';
  return state === 'PENDING' && expired ? 'EXPIRED' : state;
}

export const RX_TERMINAL_STATES: readonly RxStoredState[] = [
  'GIVEN',
  'NOT_TAKEN',
  'BOUGHT_OUTSIDE',
];
const TERMINAL = RX_TERMINAL_STATES;

/** Completed when every line is Given, Not taken or Bought outside; Expired when the days passed with lines left. */
export function prescriptionStatus(
  stored: ReadonlyArray<RxStoredState | undefined>,
  expired: boolean,
): RxStatus {
  const states = stored.map((s) => s ?? 'PENDING');
  if (states.length > 0 && states.every((s) => TERMINAL.includes(s))) return 'COMPLETED';
  if (expired) return 'EXPIRED';
  return states.some((s) => s === 'GIVEN' || s === 'PARTLY_GIVEN') ? 'PARTLY_DISPENSED' : 'OPEN';
}

/** 9876543210 becomes ••••••3210 (the last digits stay so a person can tell two numbers apart). */
export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 0) return null;
  const keep = Math.min(C.phoneVisibleDigits, digits.length);
  return `${'•'.repeat(Math.max(digits.length - keep, 0))}${digits.slice(-keep)}`;
}

export type RxSearch = {
  q: string;
  /** letters and digits of the text, for a name or a UHID */
  text: string | null;
  /** at least phoneSearchMinDigits digits: a phone number or part of one */
  phoneDigits: string | null;
  /** a token such as T12 or 12: the token number of today's visits */
  tokenNo: number | null;
  /** the text held only wildcard characters: nothing can match */
  matchesNothing?: boolean;
};

/** What a search text may be: a name, a UHID, a phone number, or a token (T12 or 12). */
export function parseSearch(raw: string | undefined): RxSearch | null {
  const typed = (raw ?? '').trim().replace(/\s+/g, ' ').slice(0, C.searchMaxLength);
  if (typed === '') return null;
  // the database would treat these as wildcards; a name or number never holds them
  const q = typed.replace(/[%_\\]/g, '').trim();
  if (q === '')
    return { q: '', text: null, phoneDigits: null, tokenNo: null, matchesNothing: true };
  const digits = q.replace(/\D/g, '');
  const onlyPhoneChars = /^[+\d\s()-]+$/.test(q);
  const token = /^[A-Za-z]{0,4}-?(\d{1,6})$/.exec(q);
  return {
    q,
    text: q,
    phoneDigits: onlyPhoneChars && digits.length >= C.phoneSearchMinDigits ? digits : null,
    tokenNo: token ? Number(token[1]) : null,
  };
}

export function isMarkable(state: unknown): state is RxStoredState {
  return typeof state === 'string' && (RX_MARKABLE_STATES as readonly string[]).includes(state);
}

export const isStoredState = (state: unknown): state is RxStoredState =>
  typeof state === 'string' && (RX_LINE_STATES as readonly string[]).includes(state);
