import { staffRoute } from '@/lib/auth/staff-route';

type Context = { params: Promise<{ id: string }> };

/** GET .../opening-imports/:id/errors: only the rows with a problem, as an Excel file. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  return staffRoute({
    method: 'GET',
    path: `/pharmacy/stock/opening-imports/${encodeURIComponent(id)}/errors`,
    download: {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: 'opening-stock-errors.xlsx',
    },
  });
}
