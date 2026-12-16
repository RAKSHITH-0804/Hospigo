import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/radiology/reports/summary/export: the admin totals as an Excel file. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query: Record<string, string> = {};
  for (const key of ['from', 'to']) {
    const value = params.get(key);
    if (value) query[key] = value;
  }
  return staffRoute({
    method: 'GET',
    path: '/radiology/reports/summary/export',
    query,
    download: {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: 'radiology-totals.xlsx',
    },
  });
}
