/** Settings, OPD, Tests (Phase 3): the shapes of the API answers and the route paths. */

export const API_TESTS = '/settings/tests';

export const TEST_CATEGORY_ROUTES = {
  list: '/api/staff/settings/tests',
  suggestions: '/api/staff/settings/tests/radiology-suggestions',
  confirm: '/api/staff/settings/tests/radiology-suggestions/confirm',
} as const;

/** The filter values of the list. The words are in staff-copy; the categories themselves come from the API. */
export type TestCategory = 'LAB' | 'RADIOLOGY';
export type TestCategoryFilter = '' | TestCategory;

export type TestRow = {
  id: string;
  code: string;
  name: string;
  active: boolean;
  category: TestCategory;
  /** A code from the API list (see `modalities` of the list answer); null for LAB. */
  modality: string | null;
};

export type TestsResponse = {
  items: TestRow[];
  total: number;
  page: number;
  pageSize: number;
  categories: TestCategory[];
  /** The scan kinds the API accepts: the screen only adds words for them. */
  modalities: string[];
};

export type SuggestionRow = TestRow & { suggestedModality: string };
export type SuggestionsResponse = { items: SuggestionRow[]; max: number };
