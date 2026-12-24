import {
  RADIOLOGY_MODALITY_CODES,
  type RadiologyModalityCode,
} from '../radiology-core/radiology.config';

/** Phase 3: category and modality of a test (charge item). No UI text here (the web has its own copy file). */
export const CHARGE_ITEM_CATEGORIES = ['LAB', 'RADIOLOGY'] as const;
export type ChargeItemCategoryCode = (typeof CHARGE_ITEM_CATEGORIES)[number];

/**
 * The kinds of scan a RADIOLOGY test may name. The API is the one place that knows the list; the web
 * screen gets it in the answer of GET /settings/tests and only adds the words for each code.
 */
export const RADIOLOGY_MODALITIES = RADIOLOGY_MODALITY_CODES;
export type ModalityCode = RadiologyModalityCode;

/** The kinds the name-based suggestion can tell apart (the other kinds are chosen by hand). */
type SuggestedModality = 'XRAY' | 'USG' | 'CT' | 'MRI';

/** What the suggestion list looks for in the NAME of a lab test (case does not matter). Nothing moves by itself. */
export const MODALITY_NAME_PATTERNS: Record<SuggestedModality, readonly RegExp[]> = {
  XRAY: [/\bx[\s-]?ray\b/i, /\bradiograph/i],
  USG: [/\busg\b/i, /\bultrasound\b/i, /\bsonograph/i],
  CT: [/\bct\b/i, /\bcat scan\b/i, /\bcomputed tomography\b/i],
  MRI: [/\bmri\b/i, /\bmagnetic resonance\b/i],
};

export const TEST_CATEGORIES_CONFIG = {
  idPattern: /^[A-Za-z0-9_-]{1,64}$/,
  listDefaultPageSize: 25,
  listMaxPageSize: 100,
  searchMaxLength: 60,
  /** The most tests the suggestion list shows and the most one confirmation may move. */
  suggestionsMax: 200,
} as const;

export const TEST_CATEGORIES_AUDIT = {
  action: 'CHARGE_ITEM_CATEGORY_CHANGE',
  entityType: 'charge_items',
} as const;

/** The modality a test name suggests, or null when it looks like none of them. */
export function suggestModality(name: string): SuggestedModality | null {
  for (const modality of Object.keys(MODALITY_NAME_PATTERNS) as SuggestedModality[]) {
    if (MODALITY_NAME_PATTERNS[modality].some((p) => p.test(name))) {
      return modality;
    }
  }
  return null;
}
