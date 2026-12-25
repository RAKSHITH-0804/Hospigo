import { proxyReportFile } from '@/lib/radiology/report-file-proxy';

type Context = { params: Promise<{ id: string }> };

/** GET /api/staff/radiology/reports/:id/file: a report file (see proxyReportFile). */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return proxyReportFile(`/radiology/reports/${encodeURIComponent(id)}/file`);
}
