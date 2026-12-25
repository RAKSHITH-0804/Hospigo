import { SETTINGS_BASE_ROUTE } from '@/config/settings-sections';

/** Where IPD setup lives: in Settings, with the other module set-up. */
export const IPD_SETUP_HREF = `${SETTINGS_BASE_ROUTE}/ipd-setup`;

/** The Inpatient API calls the browser may make through /api/staff/ipd. `:id` is one record id. */
type Route = { method: 'GET' | 'POST' | 'PUT'; path: string; query?: readonly string[] };

export const IPD_ROUTES: readonly Route[] = [
  { method: 'GET', path: 'setup' },
  { method: 'GET', path: 'bed-board' },
  { method: 'GET', path: 'rooms' },
  { method: 'POST', path: 'categories' },
  { method: 'PUT', path: 'categories/:id' },
  { method: 'POST', path: 'categories/:id/rates' },
  { method: 'POST', path: 'categories/:id/remove' },
  { method: 'POST', path: 'wards' },
  { method: 'POST', path: 'wards/bulk' },
  { method: 'PUT', path: 'wards/:id' },
  { method: 'POST', path: 'wards/:id/remove' },
  { method: 'POST', path: 'wards/:id/beds' },
  { method: 'PUT', path: 'beds/:id' },
  { method: 'POST', path: 'beds/:id/remove' },
  { method: 'PUT', path: 'settings' },
  { method: 'GET', path: 'room-rates' },
  {
    method: 'GET',
    path: 'admissions',
    query: ['status', 'doctorId', 'categoryId', 'billing', 'q', 'page'],
  },
  { method: 'GET', path: 'admissions/:id' },
  { method: 'GET', path: 'doctors' },
  { method: 'PUT', path: 'admissions/:id/details' },
  { method: 'POST', path: 'admissions/:id/billing' },
  { method: 'GET', path: 'visiting-doctors' },
  { method: 'POST', path: 'visiting-doctors/:id/active' },
  { method: 'POST', path: 'visiting-doctors/:id/login' },
  { method: 'POST', path: 'visiting-doctors/:id/login/end' },
  { method: 'GET', path: 'tally/patients' },
  { method: 'POST', path: 'tally/:id/fee' },
  { method: 'POST', path: 'admissions/:id/admitted-time' },
  { method: 'POST', path: 'admissions/:id/cancel' },
  { method: 'GET', path: 'admissions/:id/account' },
  { method: 'POST', path: 'admissions/:id/cancellation-requests' },
  { method: 'GET', path: 'cancellation-requests' },
  { method: 'POST', path: 'cancellation-requests/:id/approve' },
  { method: 'POST', path: 'cancellation-requests/:id/reject' },
  { method: 'POST', path: 'admissions/:id/account/refresh' },
  { method: 'POST', path: 'admissions/:id/charges' },
  { method: 'POST', path: 'charges/:id/reverse' },
  { method: 'POST', path: 'admissions/:id/discounts' },
  { method: 'POST', path: 'discounts/:id/reverse' },
  { method: 'GET', path: 'deposit-options' },
  { method: 'GET', path: 'deposit-receipts', query: ['q', 'page'] },
  { method: 'POST', path: 'admissions/:id/deposits' },
  { method: 'POST', path: 'admissions/:id/refund-requests' },
  { method: 'GET', path: 'refund-requests' },
  { method: 'POST', path: 'refund-requests/:id/approve' },
  { method: 'POST', path: 'refund-requests/:id/reject' },
  { method: 'GET', path: 'admissions/:id/refund-now', query: ['amountPaise'] },
  { method: 'POST', path: 'admissions/:id/refund-now' },
  { method: 'PUT', path: 'settings/refund-limit' },
  { method: 'GET', path: 'waiting/refunds' },
  { method: 'GET', path: 'waiting/cancellations' },
  { method: 'GET', path: 'waiting/discounts' },
  { method: 'GET', path: 'waiting/visit-fees' },
  { method: 'PUT', path: 'visit-fees/:id' },
  { method: 'GET', path: 'procedures' },
  { method: 'GET', path: 'procedure-items' },
  { method: 'GET', path: 'procedure-items/movable', query: ['q'] },
  { method: 'GET', path: 'procedure-items/:id/prices' },
  { method: 'POST', path: 'procedure-items' },
  { method: 'PUT', path: 'procedure-items/:id' },
  { method: 'POST', path: 'procedure-items/:id/prices' },
  { method: 'POST', path: 'procedure-items/:id/move' },
  { method: 'GET', path: 'admissions/:id/orders' },
  { method: 'POST', path: 'admissions/:id/orders' },
  { method: 'GET', path: 'admissions/:id/order-items' },
  { method: 'GET', path: 'admissions/:id/earlier-results', query: ['page'] },
  { method: 'PUT', path: 'settings/earlier-results' },
  { method: 'PUT', path: 'settings/backdate-days' },
  { method: 'POST', path: 'admissions/:id/orders/move' },
  { method: 'POST', path: 'orders/:id/done' },
  { method: 'POST', path: 'orders/:id/cancellation' },
  { method: 'POST', path: 'orders/:id/cancellation-requests' },
  { method: 'POST', path: 'scans/:id/not-done' },
  { method: 'GET', path: 'admissions/:id/tally' },
  { method: 'POST', path: 'admissions/:id/tally' },
  { method: 'POST', path: 'tally/sign' },
  { method: 'POST', path: 'tally/:id/reverse' },
  { method: 'POST', path: 'tally/:id/take-back' },
  { method: 'GET', path: 'tally/unsigned' },
  { method: 'POST', path: 'admissions' },
  { method: 'POST', path: 'admissions/:id/bed' },
  { method: 'POST', path: 'admissions/:id/transfer' },
  { method: 'POST', path: 'beds/:id/cleaned' },
];

const ID = /^[A-Za-z0-9_-]{5,60}$/;

/** The API path and the query names for an allowed call, or null. Nothing else is forwarded. */
export function isAllowedIpdCall(
  method: Route['method'],
  segments: readonly string[],
): { path: string; query: readonly string[] } | null {
  const route = IPD_ROUTES.find((r) => {
    const parts = r.path.split('/');
    return (
      r.method === method &&
      parts.length === segments.length &&
      parts.every((p, i) => (p === ':id' ? ID.test(segments[i]!) : p === segments[i]))
    );
  });
  return route ? { path: `/ipd/${segments.join('/')}`, query: route.query ?? [] } : null;
}
