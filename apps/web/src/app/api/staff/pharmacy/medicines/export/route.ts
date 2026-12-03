import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/pharmacy/medicines/export: the whole medicine list as an Excel file. */
export async function GET() {
  return staffRoute({
    method: 'GET',
    path: '/pharmacy/medicines/export',
    download: {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: 'medicines.xlsx',
    },
  });
}
