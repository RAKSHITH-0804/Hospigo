import { proxyOpdWrite } from '@/lib/opd/route-write';

/** POST /api/staff/pharmacy/stock/disposals: dispose of expired stock of one batch (the API checks the permission). */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/pharmacy/stock/disposals');
}
