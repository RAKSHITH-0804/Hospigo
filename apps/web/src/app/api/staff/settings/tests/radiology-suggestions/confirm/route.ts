import { proxyOpdWrite } from '@/lib/opd/route-write';

/** POST /api/staff/settings/tests/radiology-suggestions/confirm: move the ticked tests to Radiology. */
export async function POST(request: Request) {
  return proxyOpdWrite(request, 'POST', '/settings/tests/radiology-suggestions/confirm');
}
