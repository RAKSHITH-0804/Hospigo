/**
 * The allow-list of the one catch-all route handler of the Pharmacy billing screens
 * (/api/staff/pharmacy/billing/<path> goes to the API as /pharmacy/<path>). Deny by default: a path or a method that is
 * not listed here is a 404 and never reaches the API. The API still checks the token, the branch and the permission.
 */
export type BillingMethod = 'GET' | 'POST' | 'PUT' | 'PATCH';
type Rule = {
  method: BillingMethod;
  pattern: RegExp;
  download?: { contentType: string; fileName: string };
};

const ID = '[A-Za-z0-9_-]{1,64}';
const re = (path: string) => new RegExp(`^${path}$`);
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const BILLING_RULES: readonly Rule[] = [
  { method: 'GET', pattern: re('home-summary') },
  { method: 'GET', pattern: re('profile') },
  { method: 'PUT', pattern: re('profile') },
  { method: 'POST', pattern: re('profile/number-preview') },
  { method: 'POST', pattern: re(`profile/${ID}/licences`) },
  { method: 'PATCH', pattern: re(`profile/licences/${ID}`) },
  { method: 'GET', pattern: re('billing-settings') },
  { method: 'PUT', pattern: re('billing-settings') },
  { method: 'PATCH', pattern: re('medicines-gst/bulk') },
  { method: 'GET', pattern: re('alerts/(missing-gst|low-stock|near-expiry)') },
  { method: 'GET', pattern: re('counter/(medicines|payment-modes)') },
  { method: 'GET', pattern: re(`counter/medicines/${ID}/batches`) },
  { method: 'POST', pattern: re('sales/quote') },
  { method: 'POST', pattern: re('sales') },
  { method: 'GET', pattern: re('sales') },
  { method: 'GET', pattern: re('sales/(mine|department-summary)') },
  { method: 'GET', pattern: re(`sales/${ID}`) },
  { method: 'GET', pattern: re(`sales/${ID}/print-data`) },
  { method: 'GET', pattern: re(`sales/${ID}/returns`) },
  { method: 'POST', pattern: re(`sales/${ID}/returns`) },
  { method: 'GET', pattern: re('customers') },
  { method: 'POST', pattern: re('customers') },
  { method: 'GET', pattern: re('customers/staff-search') },
  { method: 'GET', pattern: re(`customers/${ID}`) },
  { method: 'PATCH', pattern: re(`customers/${ID}`) },
  { method: 'GET', pattern: re(`customers/${ID}/purchases`) },
  { method: 'GET', pattern: re('dues') },
  {
    method: 'GET',
    pattern: re('dues/export'),
    download: { contentType: XLSX, fileName: 'pharmacy-dues.xlsx' },
  },
  { method: 'GET', pattern: re(`dues/receipts/${ID}`) },
  { method: 'POST', pattern: re('dues/settle') },
  { method: 'GET', pattern: re(`dues/${ID}`) },
  { method: 'GET', pattern: re('offers') },
  { method: 'POST', pattern: re('offers') },
  { method: 'GET', pattern: re(`offers/${ID}`) },
  { method: 'PUT', pattern: re(`offers/${ID}`) },
  { method: 'GET', pattern: re('returns') },
  { method: 'GET', pattern: re(`returns/${ID}`) },
  { method: 'GET', pattern: re(`returns/${ID}/print-data`) },
  { method: 'GET', pattern: re('counters') },
  { method: 'POST', pattern: re('counters') },
  { method: 'PATCH', pattern: re(`counters/${ID}`) },
  { method: 'POST', pattern: re('shifts/open') },
  { method: 'GET', pattern: re('shifts/current') },
  { method: 'GET', pattern: re('shifts') },
  { method: 'GET', pattern: re(`shifts/${ID}`) },
  { method: 'POST', pattern: re(`shifts/${ID}/close`) },
  {
    method: 'GET',
    pattern: re(
      'reports/(day-collection|daily-sales|payment-modes|gst-summary|returns|discounts|price-changes|register|stock-value)',
    ),
  },
  {
    method: 'GET',
    pattern: re('reports/gst-summary/export'),
    download: { contentType: XLSX, fileName: 'pharmacy-gst-summary.xlsx' },
  },
  {
    method: 'GET',
    pattern: re('reports/day-collection/export'),
    download: { contentType: XLSX, fileName: 'pharmacy-day-collection.xlsx' },
  },
];

/** The query keys that may pass (the branch and the hospital come from the token, never from the address). */
export const BILLING_QUERY_KEYS = [
  'q',
  'page',
  'pageSize',
  'status',
  'type',
  'credit',
  'active',
  'from',
  'to',
  'date',
  'kind',
  'customerId',
  'userId',
  'layout',
] as const;

const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;

export type BillingMatch = {
  apiPath: string;
  download?: { contentType: string; fileName: string };
};

export function matchBillingRoute(
  method: string,
  segments: readonly string[],
): BillingMatch | null {
  if (segments.length === 0 || segments.length > 4) return null;
  if (!segments.every((s) => SEGMENT.test(s))) return null;
  const path = segments.join('/');
  const rule = BILLING_RULES.find((r) => r.method === method && r.pattern.test(path));
  if (!rule) return null;
  return { apiPath: `/pharmacy/${path}`, ...(rule.download ? { download: rule.download } : {}) };
}

/** Only the allowed keys, short plain values. */
export function billingQueryOf(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  const params = new URL(url).searchParams;
  for (const key of BILLING_QUERY_KEYS) {
    const value = params.get(key);
    if (value !== null && value !== '' && value.length <= 100) out[key] = value;
  }
  return out;
}
