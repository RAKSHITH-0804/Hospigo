import { isObject, MasterRuleError, onlyKeys } from './masters.rules';
import {
  CHARGE_ITEM_CATEGORIES,
  RADIOLOGY_MODALITIES,
  TEST_CATEGORIES_CONFIG as C,
  type ChargeItemCategoryCode,
} from './test-categories.config';

export type CategoryPatch = { category?: ChargeItemCategoryCode; modality?: string | null };

export function isCategory(value: unknown): value is ChargeItemCategoryCode {
  return typeof value === 'string' && (CHARGE_ITEM_CATEGORIES as readonly string[]).includes(value);
}

/** The rule shared by the screen, the import and the suggestion list: the pair must make sense. */
export function categoryProblem(
  category: ChargeItemCategoryCode,
  modality: string | null,
): { field: string; reason: string } | null {
  if (category === 'RADIOLOGY') {
    if (modality === null || modality === '') {
      return { field: 'modality', reason: 'MODALITY_REQUIRED' };
    }
    if (!(RADIOLOGY_MODALITIES as readonly string[]).includes(modality)) {
      return { field: 'modality', reason: 'MODALITY_INVALID' };
    }
    return null;
  }
  if (modality !== null && modality !== '') {
    return { field: 'modality', reason: 'MODALITY_ONLY_FOR_RADIOLOGY' };
  }
  return null;
}

/** The body of PUT /settings/tests/:id: a category and/or a modality. Nothing else is accepted. */
export function parseCategoryPatch(body: unknown): CategoryPatch {
  if (!isObject(body)) {
    throw new MasterRuleError('category', 'REQUIRED');
  }
  onlyKeys(body, ['category', 'modality']);
  const patch: CategoryPatch = {};
  if (body.category !== undefined) {
    if (!isCategory(body.category)) {
      throw new MasterRuleError('category', 'CATEGORY_INVALID');
    }
    patch.category = body.category;
  }
  if (body.modality !== undefined) {
    if (body.modality !== null && typeof body.modality !== 'string') {
      throw new MasterRuleError('modality', 'MODALITY_INVALID');
    }
    patch.modality = body.modality === null ? null : body.modality.trim().toUpperCase();
  }
  if (patch.category === undefined && patch.modality === undefined) {
    throw new MasterRuleError('category', 'REQUIRED');
  }
  return patch;
}

/** The body of the suggestion confirmation: the ticked tests, by id. */
export function parseConfirmIds(body: unknown): string[] {
  if (!isObject(body)) {
    throw new MasterRuleError('ids', 'REQUIRED');
  }
  onlyKeys(body, ['ids']);
  const ids = body.ids;
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new MasterRuleError('ids', 'REQUIRED');
  }
  if (ids.length > C.suggestionsMax) {
    throw new MasterRuleError('ids', 'TOO_MANY');
  }
  const clean = new Set<string>();
  for (const id of ids) {
    if (typeof id !== 'string' || !C.idPattern.test(id)) {
      throw new MasterRuleError('ids', 'ID_INVALID');
    }
    clean.add(id);
  }
  return [...clean];
}
