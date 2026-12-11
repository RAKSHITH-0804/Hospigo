import { fetchStaffOnServer } from '@/lib/patients/server';
import { API_BRANDING, type BrandingResponse } from '@/lib/images/types';

/** The hospital logo of a print header; none when there is no logo or this person may not read it (the print still works). */
export async function printLogoId(): Promise<string | null> {
  const result = await fetchStaffOnServer<BrandingResponse>(API_BRANDING);
  return result.status === 'ok' ? (result.data.logo?.id ?? null) : null;
}
