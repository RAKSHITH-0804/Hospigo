import { proxyOpdWrite } from '@/lib/opd/route-write';

type Context = { params: Promise<{ id: string }> };

const path = (id: string) => `/radiology/studies/${encodeURIComponent(id)}/report/typed`;

/** POST /api/staff/radiology/studies/:id/report/typed: the radiologist types the first report (the API checks who may). */
export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyOpdWrite(request, 'POST', path(id));
}

/** PUT /api/staff/radiology/studies/:id/report/typed: the typed report edited as a new version with a reason. */
export async function PUT(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyOpdWrite(request, 'PUT', path(id));
}
