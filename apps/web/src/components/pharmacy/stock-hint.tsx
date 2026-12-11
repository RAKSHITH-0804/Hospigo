'use client';

import { useEffect, useState } from 'react';
import { staffCopy } from '@/config/staff-copy';
import { ABORTED_CODE } from '@/lib/patients/client';
import { getAvailability, type Availability } from '@/lib/pharmacy/availability-client';
import { breakdownText } from '@/lib/pharmacy/stock-format';

const copy = staffCopy.pharmacy.availability;

type State = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; item: Availability };

/**
 * One calm line under a medicine in the prescription box: how much of it can be sold in this branch today (expired
 * stock is not counted). Read-only: it asks the stock check and shows the quantity, nothing else. A failure never
 * blocks prescribing.
 */
export function StockHint({ medicineId }: { medicineId: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    void getAvailability([medicineId], controller.signal).then((result) => {
      if (controller.signal.aborted || (!result.ok && result.code === ABORTED_CODE)) return;
      const item = result.ok
        ? result.data.items.find((i) => i.medicineId === medicineId)
        : undefined;
      setState(item ? { status: 'ready', item } : { status: 'failed' });
    });
    return () => controller.abort();
  }, [medicineId]);

  if (state.status === 'loading') {
    return <p className="type-small text-muted-foreground">{copy.checking}</p>;
  }
  if (state.status === 'failed') {
    return <p className="type-small text-muted-foreground">{copy.failed}</p>;
  }
  const { item } = state;
  const same = item.sameInStock ?? [];
  const sameLine =
    same.length > 0 ? (
      <p className="type-small text-foreground" data-testid="stock-hint-same">
        {copy.sameInStock.replace('{names}', same.join(', '))}
      </p>
    ) : null;
  if (item.offForBranch) {
    return (
      <>
        <p className="type-small text-destructive">{copy.off}</p>
        {sameLine}
      </>
    );
  }
  return item.inStock ? (
    <p className="type-small text-foreground" data-testid="stock-hint">
      {copy.inStock.replace('{text}', breakdownText(item.available, item))}
    </p>
  ) : (
    <>
      <p className="type-small text-destructive" data-testid="stock-hint">
        {copy.none}
      </p>
      {sameLine}
    </>
  );
}
