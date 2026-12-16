import { proxyOpdWrite } from '@/lib/opd/route-write';

/** POST /api/staff/radiology/report-reviews: raise a Report review visit (no token, no fee) for a patient with a ready report. */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/radiology/report-reviews');
}
