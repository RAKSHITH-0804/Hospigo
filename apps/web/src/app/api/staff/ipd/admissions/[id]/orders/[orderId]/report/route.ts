import { proxyReportFile } from '@/lib/radiology/report-file-proxy';

type Context = { params: Promise<{ id: string; orderId: string }> };

/** The report of one inpatient order, asked through its admission only (the API checks both). */
export async function GET(_request: Request, context: Context) {
  const { id, orderId } = await context.params;
  return proxyReportFile(
    `/ipd/admissions/${encodeURIComponent(id)}/orders/${encodeURIComponent(orderId)}/report`,
  );
}
