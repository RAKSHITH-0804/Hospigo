import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/pharmacy/suppliers/export: the whole supplier list as an Excel file. */
export async function GET() {
  return staffRoute({
    method: 'GET',
    path: '/pharmacy/suppliers/export',
    download: {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: 'suppliers.xlsx',
    },
  });
}
