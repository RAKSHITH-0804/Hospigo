import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ visitId: string }> };

/** POST /api/staff/radiology/investigations/:visitId/bills: bill lab tests and scans, ONE bill and ONE receipt. */
export async function POST(request: Request, context: Context) {
  const { visitId } = await context.params;
  return proxyOpdWrite(
    request,
    'POST',
    `/radiology/investigations/${encodeURIComponent(visitId)}/bills`,
  );
}
