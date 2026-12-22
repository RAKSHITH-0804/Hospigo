'use client';

import Link from 'next/link';
import { useState } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { PageHeader } from '@/components/ui/page-header';
import { staffCopy } from '@/config/staff-copy';
import { loadBoard } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { BedBoard, BedStatus } from '@/lib/ipd/types';
import { errorMessageFor } from '@/lib/patients/client';

const TONE: Record<BedStatus, 'success' | 'info' | 'warning'> = {
  AVAILABLE: 'success',
  OCCUPIED: 'info',
  CLEANING: 'warning',
};

/** Every ward and room of the branch with its beds, filtered by room category. */
export function BedBoardScreen({
  initial,
  initialErrorCode,
  canSetup,
}: {
  initial: BedBoard | null;
  initialErrorCode: string | null;
  canSetup: boolean;
}) {
  const copy = staffCopy.ipd.board;
  const [board, setBoard] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setBusy(true);
    const result = await loadBoard();
    setBusy(false);
    if (result.ok) {
      setBoard(result.data);
      setError(null);
    } else {
      setError(ipdErrorMessage(result));
    }
  }

  // a chosen category that is gone after a refresh means "all" again
  const chosen = board?.categories.some((c) => c.id === category) ? category : '';
  const wards = (board?.wards ?? []).filter((w) => !chosen || w.categoryId === chosen);

  return (
    <div className="section-stack">
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <Button type="button" variant="outline" disabled={busy} onClick={() => void refresh()}>
            {copy.refresh}
          </Button>
        }
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {board && board.categories.length > 1 ? (
        <FilterTabs
          label={copy.filterLabel}
          value={chosen}
          onChange={setCategory}
          items={[
            { value: '', label: copy.all },
            ...board.categories.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
      ) : null}
      {board && board.wards.length === 0 ? (
        <EmptyState
          title={copy.emptyTitle}
          description={canSetup ? copy.emptyHint : undefined}
          action={
            canSetup ? (
              <Link href="/app/ipd/setup" className={buttonVariants({ variant: 'default' })}>
                {copy.openSetup}
              </Link>
            ) : undefined
          }
        />
      ) : null}
      <div className="ipd-ward-grid">
        {wards.map((ward) => (
          <section key={ward.id} className="form-card section-stack" aria-label={ward.name}>
            <div className="cluster">
              <h2 className="type-label-strong">{ward.name}</h2>
              <span className="type-small text-muted-foreground">{ward.categoryName}</span>
              {ward.gender !== 'ANYONE' ? (
                <Badge variant="neutral">{staffCopy.ipd.genders[ward.gender]}</Badge>
              ) : null}
            </div>
            <ul className="ipd-bed-grid">
              {ward.beds.map((bed) => (
                <li key={bed.id} className="ipd-bed" data-status={bed.status}>
                  <span className="type-label">
                    {staffCopy.ipd.bedShort.replace('{n}', String(bed.bedNo))}
                  </span>
                  <Badge variant={TONE[bed.status]}>{staffCopy.ipd.bedStatus[bed.status]}</Badge>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
