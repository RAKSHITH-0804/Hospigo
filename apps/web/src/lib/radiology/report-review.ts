import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';

/** Why a patient with a ready report cannot have a free Report review (the API's stable codes). */
export type ReportReviewBlock = 'NO_RECENT_CONSULTATION' | 'ALREADY_RAISED';

/** One patient with a ready report: only readiness, never the report or the scan names (a nurse may see this). */
export type ReportReviewCandidate = {
  patient: { id: string; uhid: string; name: string };
  reportReady: true;
  eligible: boolean;
  orderingVisitId: string | null;
  doctorName: string | null;
  reason: ReportReviewBlock | null;
};

export const REPORT_REVIEW_ROUTES = {
  candidates: '/api/staff/radiology/report-reviews/candidates',
  create: '/api/staff/radiology/report-reviews',
} as const;

/** The fewest characters the search needs, and how long to wait after typing (milliseconds). */
export const REPORT_REVIEW_SEARCH = { minChars: 2, delayMs: 250 } as const;

export function searchReportReviewCandidates(
  q: string,
  signal?: AbortSignal,
): Promise<PatientsApiResult<{ items: ReportReviewCandidate[] }>> {
  return patientsApi<{ items: ReportReviewCandidate[] }>(
    `${REPORT_REVIEW_ROUTES.candidates}?q=${encodeURIComponent(q.trim())}`,
    { signal },
  );
}

export function raiseReportReview(body: {
  patientId: string;
  orderingVisitId?: string | null;
}): Promise<PatientsApiResult<{ replayed: boolean; visitId: string }>> {
  return patientsApi<{ replayed: boolean; visitId: string }>(REPORT_REVIEW_ROUTES.create, {
    method: 'POST',
    body,
  });
}
