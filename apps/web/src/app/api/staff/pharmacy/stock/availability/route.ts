import { staffRoute } from '@/lib/auth/staff-route';

/** GET /api/staff/pharmacy/stock/availability: the quantity of the asked medicines that can be sold in this branch. */
export async function GET(request: Request) {
  const medicineIds = new URL(request.url).searchParams.get('medicineIds');
  return staffRoute({
    method: 'GET',
    path: '/pharmacy/stock/availability',
    query: medicineIds ? { medicineIds } : {},
  });
}
