import { listAllActiveConsumables } from './all-consumables';
import { listConsumables } from './client';
import type { ConsumableRow } from './types';

jest.mock('./client', () => ({ listConsumables: jest.fn() }));

const list = jest.mocked(listConsumables);
const item = (n: number): ConsumableRow => ({
  id: `i${n}`,
  code: `C${n}`,
  name: `Film pack ${n}`,
  kind: 'FILM',
  unit: 'PACK',
  onHand: 1,
  lowStockLevel: 0,
  low: false,
  active: true,
});
const pageOf = (from: number, count: number, total: number, page: number) => ({
  ok: true as const,
  data: {
    items: Array.from({ length: count }, (_, i) => item(from + i)),
    total,
    page,
    pageSize: 100,
  },
});

beforeEach(() => jest.resetAllMocks());

describe('listAllActiveConsumables', () => {
  it('reads every page, active items only, until the total is reached', async () => {
    list
      .mockResolvedValueOnce(pageOf(1, 100, 230, 1))
      .mockResolvedValueOnce(pageOf(101, 100, 230, 2))
      .mockResolvedValueOnce(pageOf(201, 30, 230, 3));
    const result = await listAllActiveConsumables();
    expect(result.ok && result.data.map((i) => i.id)).toEqual(
      Array.from({ length: 230 }, (_, i) => `i${i + 1}`),
    );
    expect(list.mock.calls.map((c) => [c[0].page, c[0].activeOnly, c[0].pageSize])).toEqual([
      [1, true, 100],
      [2, true, 100],
      [3, true, 100],
    ]);
  });

  it('asks once when one page holds everything, or there is nothing', async () => {
    list.mockResolvedValueOnce(pageOf(1, 0, 0, 1));
    expect(await listAllActiveConsumables()).toEqual({ ok: true, data: [] });
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('fails as a whole when a later page fails', async () => {
    const refusal = { ok: false as const, status: 403, code: 'FORBIDDEN' };
    list.mockResolvedValueOnce(pageOf(1, 100, 150, 1)).mockResolvedValueOnce(refusal as never);
    expect(await listAllActiveConsumables()).toEqual(refusal);
  });
});
