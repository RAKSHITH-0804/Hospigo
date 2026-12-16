import { VisitScans } from '@/components/radiology/visit-scans';
import { fetchStaffOnServer } from '@/lib/patients/server';
import { apiRadiologyVisitStudies, type VisitStudiesResponse } from '@/lib/radiology/types';

/**
 * Server part of the scan reports on a visit: it reads the list while the rest of the page is already on screen (it sits
 * inside a Suspense boundary, so it never slows the first paint). A visit with no scan shows nothing at all.
 */
export async function VisitScansSection({ visitId }: { visitId: string }) {
  const result = await fetchStaffOnServer<VisitStudiesResponse>(apiRadiologyVisitStudies(visitId));
  if (result.status === 'ok' && result.data.items.length === 0) {
    return null;
  }
  return <VisitScans visitId={visitId} initial={result.status === 'ok' ? result.data : null} />;
}
