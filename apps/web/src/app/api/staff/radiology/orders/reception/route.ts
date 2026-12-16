import { proxyOpdWrite } from '@/lib/opd/route-write';

/** POST /api/staff/radiology/orders/reception: raise a scan order at the reception without a consultation. */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/radiology/orders/reception');
}
