import { patientsWebConfig } from '@/config/patients';
import { SEARCH_CONFIG, searchLinks, type SearchSources } from '@/config/search';
import { formatDateAndTime } from '@/lib/format-datetime';
import { ABORTED_CODE, buildListPath, patientsApi } from '@/lib/patients/client';
import { ageDisplay, EMPTY_VALUE, formatPhoneDisplay, genderLabel } from '@/lib/patients/format';
import type { PatientListResponse } from '@/lib/patients/types';
import { billingUrl } from '@/lib/pharmacy/billing-api';
import type { Paged } from '@/lib/pharmacy/billing-types';
import type { SaleRow } from '@/lib/pharmacy/bills-types';
import { PHARMACY_MEDICINE_ROUTES, type MedicinesResponse } from '@/lib/pharmacy/types';
import { RADIOLOGY_ROUTES, type ReceiptsResponse } from '@/lib/radiology/types';

/**
 * The record lists of the top bar search. Only existing list reads are used, and only reads that write no activity
 * line for each call (so typing does not fill the log): IPD admissions, consultation bills and deposit receipts are
 * audited lists and are left out on purpose. Nothing is kept: the answers live in the open search box only.
 */
export const RECORD_KINDS = ['patients', 'bills', 'testReceipts', 'medicines'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export type RecordHit = { id: string; title: string; detail: string; href: string };

export type RecordResult = { ok: true; hits: RecordHit[] } | { ok: false; code: string };

const allowed = (kind: RecordKind, sources: SearchSources): boolean => Boolean(sources[kind]);

/** An Indian mobile number, with or without its prefix. It finds a patient, never a bill number or a medicine. */
const PHONE_TEXT = /^(\+?91|0)?[6-9]\d{9}$/;
const NO_PHONE_SEARCH: readonly RecordKind[] = ['bills', 'medicines', 'testReceipts'];

/** A phone number is not sent to a list that cannot search by it. */
const useful = (kind: RecordKind, query: string): boolean =>
  !NO_PHONE_SEARCH.includes(kind) || !PHONE_TEXT.test(query.replace(/[\s()-]/g, ''));

const minLengthOf = (kind: RecordKind): number =>
  kind === 'patients' ? patientsWebConfig.searchMinLength : SEARCH_CONFIG.recordMinLength;

/** The kinds that would be asked for this text: allowed for the person and long enough. */
export function recordKindsFor(sources: SearchSources, query: string): RecordKind[] {
  const length = query.trim().length;
  return RECORD_KINDS.filter(
    (k) => allowed(k, sources) && useful(k, query) && length >= minLengthOf(k),
  );
}

/** The shortest text that searches any record, or null when the person may search none. */
export function recordMinLength(sources: SearchSources): number | null {
  const lengths = RECORD_KINDS.filter((k) => allowed(k, sources)).map(minLengthOf);
  return lengths.length ? Math.min(...lengths) : null;
}

const asked = (q: string) =>
  new URLSearchParams({ q, pageSize: String(SEARCH_CONFIG.recordLimit) }).toString();

async function read<T>(
  path: string,
  signal: AbortSignal,
  toHits: (data: T) => RecordHit[],
): Promise<RecordResult | null> {
  const res = await patientsApi<T>(path, { signal });
  if (signal.aborted || (!res.ok && res.code === ABORTED_CODE)) return null;
  if (!res.ok) {
    // the API did not take this text (too short for it): nothing found, not a failure
    if (res.status === 400 && res.fieldErrors?.q) return { ok: true, hits: [] };
    return { ok: false, code: res.code };
  }
  return { ok: true, hits: toHits(res.data).slice(0, SEARCH_CONFIG.recordLimit) };
}

/** One list, one request. Null when it was cancelled; nothing is sent for a kind the person may not read. */
export async function searchRecords(
  kind: RecordKind,
  sources: SearchSources,
  query: string,
  signal: AbortSignal,
): Promise<RecordResult | null> {
  if (!allowed(kind, sources) || !useful(kind, query)) return null;
  const q = query.trim();
  if (kind === 'patients') {
    const path = buildListPath({
      sort: patientsWebConfig.listSortDefault,
      page: 1,
      pageSize: SEARCH_CONFIG.recordLimit,
      q,
    });
    return read<PatientListResponse>(path, signal, (data) =>
      data.items.map((p) => ({
        id: p.id,
        title: p.name,
        detail: [
          p.uhid,
          genderLabel(p.gender),
          p.ageYears === null ? EMPTY_VALUE : ageDisplay(p),
          formatPhoneDisplay(p.phone),
        ].join(' · '),
        href: searchLinks.patient(p.id),
      })),
    );
  }
  if (kind === 'bills') {
    return read<Paged<SaleRow>>(billingUrl(sources.bills!, { q }), signal, (data) =>
      data.items.map((b) => ({
        id: b.id,
        title: b.saleNumber,
        detail: formatDateAndTime(b.createdAt),
        href: searchLinks.bill(b.id),
      })),
    );
  }
  if (kind === 'testReceipts') {
    const path = `${RADIOLOGY_ROUTES.hubReceipts}?${asked(q)}`;
    return read<ReceiptsResponse>(path, signal, (data) =>
      data.items.map((r) => ({
        id: r.id,
        title: r.billNumber,
        detail: `${r.patient.name} · ${r.patient.uhid}`,
        href: searchLinks.testReceipt(r.billNumber),
      })),
    );
  }
  const path = `${PHARMACY_MEDICINE_ROUTES.list}?${asked(q)}`;
  return read<MedicinesResponse>(path, signal, (data) =>
    data.items.map((m) => ({
      id: m.id,
      title: m.name,
      detail: [m.code, m.strength, m.form].filter(Boolean).join(' · '),
      href: searchLinks.medicine(m.code),
    })),
  );
}
