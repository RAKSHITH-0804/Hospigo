import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/settings/tests/radiology-suggestions: lab tests that look like scans (read only). */
export async function GET() {
  return staffRoute({ method: 'GET', path: '/settings/tests/radiology-suggestions' });
}
