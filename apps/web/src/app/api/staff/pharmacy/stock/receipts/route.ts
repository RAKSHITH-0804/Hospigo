import { staffRoute } from '@/lib/auth/staff-route';
import { proxyOpdWrite } from '@/lib/opd/route-write';

const FORWARDED = ['q', 'supplierId', 'page', 'pageSize'] as const;

/** GET /api/staff/pharmacy/stock/receipts: the goods receipts of this branch. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  for (const key of FORWARDED) {
    const value = url.searchParams.get(key);
    if (value !== null && value !== '') {
      query[key] = value;
    }
  }
  return staffRoute({ method: 'GET', path: '/pharmacy/stock/receipts', query });
}

/** POST /api/staff/pharmacy/stock/receipts: receive goods. */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/pharmacy/stock/receipts');
}
