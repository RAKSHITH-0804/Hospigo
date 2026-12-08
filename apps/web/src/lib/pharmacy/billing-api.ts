import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';

/** The one catch-all route handler of the Pharmacy billing screens (see billing-routes.ts for what it lets through). */
export const BILLING_API = '/api/staff/pharmacy/billing';

/** The API path the server pages read directly (first paint), without our own route handler. */
export const apiPath = (path: string) => `/pharmacy/${path}`;

export type BillingQuery = Record<string, string | number | boolean | null | undefined>;

export function billingUrl(path: string, query?: BillingQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return `${BILLING_API}/${path}${text ? `?${text}` : ''}`;
}

export function billingGet<T>(
  path: string,
  query?: BillingQuery,
  signal?: AbortSignal,
): Promise<PatientsApiResult<T>> {
  return patientsApi<T>(billingUrl(path, query), { method: 'GET', signal });
}

export function billingSend<T>(
  method: 'POST' | 'PUT' | 'PATCH',
  path: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<PatientsApiResult<T>> {
  return patientsApi<T>(billingUrl(path), { method, body, signal });
}

/**
 * A new idempotency key for one attempt to save money. The caller makes it ONCE when the person starts the action and
 * sends the same key again if the answer is lost (a retry), so a double click or a flaky network never makes two bills.
 */
export function newAttemptKey(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${random}`.slice(0, 80);
}
