import { proxyReportUpload } from '@/lib/radiology/route-upload';

type Context = { params: Promise<{ id: string }> };

/** POST /api/staff/radiology/studies/:id/report: the first report (Word .docx or PDF). */
export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyReportUpload(request, `/radiology/studies/${encodeURIComponent(id)}/report`, 'POST');
}

/** PUT /api/staff/radiology/studies/:id/report: a new version with a reason (the API allows only the radiologist). */
export async function PUT(request: Request, context: Context) {
  const { id } = await context.params;
  return proxyReportUpload(request, `/radiology/studies/${encodeURIComponent(id)}/report`, 'PUT');
}
