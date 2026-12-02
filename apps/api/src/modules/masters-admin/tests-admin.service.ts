import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma';
import { CLOCK, type Clock } from '../../common/clock';
import { TenantDb } from '../../database/tenant-db';
import {
  auditMaster,
  conflict,
  invalid,
  lockMasters,
  notFound,
  parsed,
  type MasterActor,
} from './masters-support';
import {
  CHARGE_ITEM_CATEGORIES,
  RADIOLOGY_MODALITIES,
  suggestModality,
  TEST_CATEGORIES_AUDIT,
  TEST_CATEGORIES_CONFIG as C,
  type ChargeItemCategoryCode,
} from './test-categories.config';
import {
  categoryProblem,
  isCategory,
  parseCategoryPatch,
  parseConfirmIds,
} from './test-categories.rules';

export type TestView = {
  id: string;
  code: string;
  name: string;
  active: boolean;
  category: ChargeItemCategoryCode;
  modality: string | null;
};

export type TestsListQuery = { q?: string; category?: string; page?: number; pageSize?: number };

function view(r: TestView): TestView {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    active: r.active,
    category: r.category,
    modality: r.modality,
  };
}

/**
 * The tests of the hospital with their category (Phase 3). Tests are made by the Excel upload and priced on
 * the Prices screen; this service only lists them and changes their category and modality. Old bills and
 * orders keep their own copies of the test, so nothing that was billed changes. The doctor's list of tests
 * and the billing screens still show BOTH categories.
 */
@Injectable()
export class TestsAdminService {
  constructor(
    private readonly tenantDb: TenantDb,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(actor: MasterActor, query: TestsListQuery) {
    const category = query.category ?? '';
    if (category !== '' && !isCategory(category)) {
      return invalid('category', 'CATEGORY_INVALID');
    }
    const q = (query.q ?? '').trim().slice(0, C.searchMaxLength);
    const rawSize = Number.isFinite(query.pageSize)
      ? Number(query.pageSize)
      : C.listDefaultPageSize;
    const pageSize = Math.min(Math.max(Math.trunc(rawSize), 1), C.listMaxPageSize);
    const rawPage = Number.isFinite(query.page) ? Number(query.page) : 1;
    const page = Math.max(Math.trunc(rawPage), 1);
    const where: Prisma.ChargeItemWhereInput = {
      tenantId: actor.tenantId,
      kind: 'INVESTIGATION',
      ...(category ? { category: category as ChargeItemCategoryCode } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { code: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return this.tenantDb.withTenant(async (tx) => {
      const total = await tx.chargeItem.count({ where });
      const rows = await tx.chargeItem.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      return {
        items: rows.map(view),
        total,
        page,
        pageSize,
        categories: [...CHARGE_ITEM_CATEGORIES],
        modalities: [...RADIOLOGY_MODALITIES],
      };
    });
  }

  async update(actor: MasterActor, id: string, body: unknown): Promise<TestView> {
    const patch = parsed(() => parseCategoryPatch(body));
    return this.tenantDb.withTenant(async (tx) => {
      await lockMasters(tx, actor.tenantId, this.clock.now());
      const item = await tx.chargeItem.findFirst({
        where: { id, tenantId: actor.tenantId, kind: 'INVESTIGATION' },
      });
      if (!item) {
        return notFound();
      }
      const category = patch.category ?? item.category;
      // A test moved back to LAB loses its modality; a modality alone changes the scan kind of a RADIOLOGY test.
      const modality =
        patch.modality !== undefined ? patch.modality : category === 'LAB' ? null : item.modality;
      const problem = categoryProblem(category, modality);
      if (problem) {
        return invalid(problem.field, problem.reason);
      }
      const changed: string[] = [];
      if (category !== item.category) changed.push('category');
      if (modality !== item.modality) changed.push('modality');
      if (changed.length === 0) {
        return view(item);
      }
      const saved = await tx.chargeItem.update({ where: { id }, data: { category, modality } });
      await auditMaster(tx, actor, TEST_CATEGORIES_AUDIT, id, { kind: 'UPDATE', changed });
      return view(saved);
    });
  }

  /** Lab tests whose NAME looks like X-ray, USG, CT or MRI. Read only: nothing is changed here. */
  async suggestions(actor: MasterActor) {
    return this.tenantDb.withTenant(async (tx) => {
      const rows = await tx.chargeItem.findMany({
        where: { tenantId: actor.tenantId, kind: 'INVESTIGATION', category: 'LAB' },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      const items = rows
        .map((r) => ({ ...view(r), suggestedModality: suggestModality(r.name) }))
        .filter((r) => r.suggestedModality !== null)
        .slice(0, C.suggestionsMax);
      return { items, max: C.suggestionsMax };
    });
  }

  /**
   * Moves ONLY the ticked tests to RADIOLOGY, each with the modality its name suggests. All or nothing: a
   * test that is gone, already RADIOLOGY, or no longer looks like a scan refuses the whole request.
   */
  async confirmSuggestions(actor: MasterActor, body: unknown): Promise<{ moved: number }> {
    const ids = parsed(() => parseConfirmIds(body));
    return this.tenantDb.withTenant(async (tx) => {
      await lockMasters(tx, actor.tenantId, this.clock.now());
      const rows = await tx.chargeItem.findMany({
        where: {
          tenantId: actor.tenantId,
          kind: 'INVESTIGATION',
          category: 'LAB',
          id: { in: ids },
        },
      });
      const plan = rows.map((r) => ({ id: r.id, modality: suggestModality(r.name) }));
      if (rows.length !== ids.length || plan.some((p) => p.modality === null)) {
        return conflict('NOT_SUGGESTED');
      }
      for (const p of plan) {
        await tx.chargeItem.update({
          where: { id: p.id },
          data: { category: 'RADIOLOGY', modality: p.modality },
        });
        await auditMaster(tx, actor, TEST_CATEGORIES_AUDIT, p.id, {
          kind: 'SUGGESTION_CONFIRMED',
          changed: ['category', 'modality'],
        });
      }
      return { moved: plan.length };
    });
  }
}
