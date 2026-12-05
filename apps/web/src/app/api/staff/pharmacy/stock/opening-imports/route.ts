import { proxyListUpload } from '@/lib/imports/route-upload';
import { staffRoute } from '@/lib/auth/staff-route';

const BASE = '/pharmacy/stock/opening-imports';

/** GET /api/staff/pharmacy/stock/opening-imports: the opening stock imports of this branch. */
export async function GET(request: Request) {
  const page = new URL(request.url).searchParams.get('page');
  return staffRoute({ method: 'GET', path: BASE, query: page ? { page } : {} });
}

/** POST /api/staff/pharmacy/stock/opening-imports: upload the Excel file and get the preview. */
export async function POST(request: Request) {
  return proxyListUpload(request, BASE);
}
