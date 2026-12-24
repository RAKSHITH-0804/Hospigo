import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import type { ActivityPage, ActivityQuery } from './types';

/** One page of the activity log through the web server (the token never reaches the browser). */
export function fetchActivityPage(
  endpoint: string,
  query: ActivityQuery,
): Promise<PatientsApiResult<ActivityPage>> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value) {
      params.set(key, value);
    }
  }
  const qs = params.toString();
  return patientsApi<ActivityPage>(qs ? `${endpoint}?${qs}` : endpoint);
}
