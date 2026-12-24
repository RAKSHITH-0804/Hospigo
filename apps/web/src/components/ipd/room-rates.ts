'use client';

import { useEffect, useMemo, useState } from 'react';
import { loadRoomRates } from '@/lib/ipd/client';
import type { RoomRates } from '@/lib/ipd/types';

const NONE: RoomRates['items'] = [];

/**
 * Today's room rates, for explaining rooms to the family. The API gives them to people who admit or allot
 * beds; for anyone else nothing is shown.
 */
export function useRoomRates() {
  const [items, setItems] = useState<RoomRates['items']>(NONE);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadRoomRates().then((result) => {
      if (!alive) return;
      if (result.ok) setItems(result.data.items);
      // not allowed to see them is not a failure
      else setFailed(result.status !== 403);
    });
    return () => {
      alive = false;
    };
  }, []);

  const byCategory = useMemo(
    () => (items.length > 0 ? new Map(items.map((i) => [i.categoryId, i.ratePaise])) : undefined),
    [items],
  );
  return { items, byCategory, failed };
}
