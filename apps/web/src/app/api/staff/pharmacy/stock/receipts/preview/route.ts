import { proxyOpdWrite } from '@/lib/opd/route-write';

/** POST /api/staff/pharmacy/stock/receipts/preview: the arithmetic of a receipt (nothing is saved). */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/pharmacy/stock/receipts/preview');
}
