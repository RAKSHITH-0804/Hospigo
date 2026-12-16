import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/radiology/payment-modes: the payment modes for the scan counter's take-payment box. */
export async function GET() {
  return staffRoute({ method: 'GET', path: '/radiology/payment-modes' });
}
