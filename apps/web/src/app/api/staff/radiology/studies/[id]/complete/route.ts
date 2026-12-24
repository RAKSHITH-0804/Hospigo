import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string }> };

/** POST /api/staff/radiology/studies/:id/complete: a step of the technician's work (the API checks the permission). */
export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyOpdWrite(request, 'POST', `/radiology/studies/${encodeURIComponent(id)}/complete`);
}
