import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/pharmacy/stock/opening-imports/template: the Excel template for the opening stock. */
export async function GET() {
  return staffRoute({
    method: 'GET',
    path: '/pharmacy/stock/opening-imports/template',
    download: {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: 'opening-stock-template.xlsx',
    },
  });
}
