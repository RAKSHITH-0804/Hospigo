import { staffRoute } from '@/lib/auth/staff-route';

/** The UHID the next new patient will get (formatted preview for the register screen; reserves nothing). */
export async function GET() {
  return staffRoute({
    method: 'GET',
    path: '/patients/uhid/next',
  });
}
