import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/pharmacy/prescriptions/view-log: who opened or printed which prescription. */
export async function GET(request: Request) {
  const page = new URL(request.url).searchParams.get('page');
  return staffRoute({
    method: 'GET',
    path: '/pharmacy/prescriptions/view-log',
    query: page ? { page } : {},
  });
}
