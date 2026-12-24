import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string }> };

/** POST /api/staff/radiology/consumables/:id/adjust: correct a count (a written reason is required). */
export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyOpdWrite(request, 'POST', `/radiology/consumables/${encodeURIComponent(id)}/adjust`);
}
