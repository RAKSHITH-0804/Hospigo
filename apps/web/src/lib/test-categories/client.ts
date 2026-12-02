import { patientsApi, type PatientsApiResult } from '@/lib/patients/client';
import {
  TEST_CATEGORY_ROUTES,
  type SuggestionsResponse,
  type TestCategory,
  type TestCategoryFilter,
  type TestRow,
  type TestsResponse,
} from './types';

/** Browser calls to the Next route handlers of the Tests screen. Tokens never reach the browser. */

export type TestsQuery = { q: string; category: TestCategoryFilter; page: number };

export function listTests(query: TestsQuery): Promise<PatientsApiResult<TestsResponse>> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.category) params.set('category', query.category);
  if (query.page > 1) params.set('page', String(query.page));
  const text = params.toString();
  return patientsApi<TestsResponse>(`${TEST_CATEGORY_ROUTES.list}${text ? `?${text}` : ''}`);
}

export function changeTestCategory(
  id: string,
  body: { category: TestCategory; modality: string | null },
): Promise<PatientsApiResult<TestRow>> {
  return patientsApi<TestRow>(`${TEST_CATEGORY_ROUTES.list}/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body,
  });
}

export function listSuggestions(): Promise<PatientsApiResult<SuggestionsResponse>> {
  return patientsApi<SuggestionsResponse>(TEST_CATEGORY_ROUTES.suggestions);
}

export function confirmSuggestions(ids: string[]): Promise<PatientsApiResult<{ moved: number }>> {
  return patientsApi<{ moved: number }>(TEST_CATEGORY_ROUTES.confirm, {
    method: 'POST',
    body: { ids },
  });
}
