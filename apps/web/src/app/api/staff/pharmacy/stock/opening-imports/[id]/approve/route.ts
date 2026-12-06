import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string }> };

/** POST .../opening-imports/:id/approve (the API checks the permission). */
export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyOpdWrite(
    request,
    'POST',
    `/pharmacy/stock/opening-imports/${encodeURIComponent(id)}/approve`,
  );
}
