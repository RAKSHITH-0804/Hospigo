import type { PatientsApiResult } from '@/lib/patients/client';
import { listConsumables } from './client';
import type { ConsumableRow } from './types';

/** The largest page the API gives (it caps a bigger request at this). */
const PAGE_SIZE = 100;

/**
 * Every active contrast and film item of the branch, for a picker: the list is read page by page until its total is
 * reached. One failed page fails the whole read, so a picker never silently offers only part of the stock.
 */
export async function listAllActiveConsumables(): Promise<PatientsApiResult<ConsumableRow[]>> {
  const rows = new Map<string, ConsumableRow>();
  for (let page = 1; ; page += 1) {
    const result = await listConsumables({
      q: '',
      kind: '',
      lowOnly: false,
      activeOnly: true,
      pageSize: PAGE_SIZE,
      page,
    });
    if (!result.ok) {
      return result;
    }
    const { items, total, pageSize } = result.data;
    for (const item of items) {
      if (item.active) {
        rows.set(item.id, item);
      }
    }
    if (items.length === 0 || page * pageSize >= total) {
      return { ok: true, data: [...rows.values()] };
    }
  }
}
