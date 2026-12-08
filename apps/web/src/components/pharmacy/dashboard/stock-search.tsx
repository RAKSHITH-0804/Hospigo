'use client';

import { useState } from 'react';
import { StockPicker } from '@/components/pharmacy/stock-picker';
import { StockHint } from '@/components/pharmacy/stock-hint';
import { staffCopy } from '@/config/staff-copy';
import { listMedicines } from '@/lib/pharmacy/client';

const copy = staffCopy.pharmacy.dashboard.search;

type Found = { id: string; name: string; code: string };

/**
 * "Is a medicine in stock?": search the medicine list, pick one, and see what is on the shelf of this branch. It is the
 * same stock check the doctor uses (a quantity only); nothing is saved.
 */
export function DashboardStockSearch() {
  const [picked, setPicked] = useState<Found | null>(null);

  async function search(q: string): Promise<Found[]> {
    const result = await listMedicines({
      q,
      active: 'true',
      schedule: '',
      branchEnabled: '',
      branchId: '',
      page: 1,
    });
    if (!result.ok) return [];
    return result.data.items.slice(0, 8).map((m) => ({ id: m.id, name: m.name, code: m.code }));
  }

  return (
    <section className="pd-card form-card-scope" aria-labelledby="pd-search-title">
      <h2 id="pd-search-title" className="type-section-title">
        {copy.title}
      </h2>
      <p className="type-small text-muted-foreground">{copy.hint}</p>
      <StockPicker<Found>
        label={copy.label}
        placeholder={copy.placeholder}
        noneText={copy.none}
        search={search}
        render={(m) => (
          <>
            <span className="type-label-strong">{m.name}</span>{' '}
            <span className="type-small text-muted-foreground">{m.code}</span>
          </>
        )}
        onPick={setPicked}
      />
      {picked ? (
        <div className="pd-answer" data-testid="pd-search-answer">
          <p className="type-label-strong">{picked.name}</p>
          <StockHint medicineId={picked.id} />
        </div>
      ) : null}
    </section>
  );
}
