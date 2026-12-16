import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/radiology/report-reviews/candidates?q=: patients with a ready report (readiness only, no report content). */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get('q') ?? '';
  return staffRoute({ method: 'GET', path: '/radiology/report-reviews/candidates', query: { q } });
}
