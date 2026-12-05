import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

/** GET /api/staff/pharmacy/stock/audits: the stock audits of this branch. */
export async function GET(request: Request) {
  const page = new URL(request.url).searchParams.get('page');
  return staffRoute({ method: 'GET', path: '/pharmacy/stock/audits', query: page ? { page } : {} });
}

/** POST /api/staff/pharmacy/stock/audits: start an audit (a count sheet). */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/pharmacy/stock/audits');
}
