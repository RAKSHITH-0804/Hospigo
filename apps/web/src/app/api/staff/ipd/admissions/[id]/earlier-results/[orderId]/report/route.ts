import { proxyReportFile } from '@/lib/radiology/report-file-proxy';

type Context = { params: Promise<{ id: string; orderId: string }> };

/** The report of one earlier test, asked through the admission only (the API checks it is listed there). */
export async function GET(_request: Request, context: Context) {
  const { id, orderId } = await context.params;
  return proxyReportFile(
    `/ipd/admissions/${encodeURIComponent(id)}/earlier-results/${encodeURIComponent(orderId)}/report`,
  );
}
