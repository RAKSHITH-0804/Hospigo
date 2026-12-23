'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { GiveBedDialog } from '@/components/ipd/bed-dialogs';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { PageHeader } from '@/components/ui/page-header';
import { staffCopy } from '@/config/staff-copy';
import { ipdSend, loadBoard } from '@/lib/ipd/client';
import { bedName } from '@/lib/ipd/beds';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import { IPD_SETUP_HREF } from '@/lib/ipd/routes';
import type { BedBoard, BedStatus, WaitingPatient } from '@/lib/ipd/types';
import { formatDateAndTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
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
  canAllot = false,
  canRead = false,
}: {
  initial: BedBoard | null;
  initialErrorCode: string | null;
  canSetup: boolean;
  /** ipd.beds.allot: give a bed to a waiting patient and mark a bed cleaned. */
  canAllot?: boolean;
  /** ipd.admissions.read: open a patient file from the board. */
  canRead?: boolean;
}) {
  const copy = staffCopy.ipd.board;
  const [board, setBoard] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [giving, setGiving] = useState<WaitingPatient | null>(null);
  const cleaning = useRef(false);
  const waitingCopy = staffCopy.ipd.waiting;

  async function markCleaned(bedId: string) {
    if (cleaning.current) return;
    cleaning.current = true;
    const result = await ipdSend('POST', `beds/${bedId}/cleaned`);
    await refresh();
    if (!result.ok) setError(ipdErrorMessage(result));
    cleaning.current = false;
  }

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
              <Link href={IPD_SETUP_HREF} className={buttonVariants({ variant: 'default' })}>
                {copy.openSetup}
              </Link>
            ) : undefined
          }
        />
      ) : null}
      {board && board.waiting.length > 0 ? (
        <section className="form-card section-stack" aria-label={waitingCopy.title}>
          <h2 className="type-label-strong">{waitingCopy.title}</h2>
          <ul className="ipd-bed-grid">
            {board.waiting.map((p) => (
              <li key={p.admissionId} className="ipd-bed">
                <span className="type-label-strong">{p.name}</span>
                <span className="type-small text-muted-foreground">{p.ipNumber}</span>
                <span className="type-small text-muted-foreground">
                  {fill(waitingCopy.since, { date: formatDateAndTime(p.admittedAt) })}
                </span>
                {canAllot ? (
                  <Button
                    type="button"
                    size="sm"
                    aria-label={`${p.name}: ${waitingCopy.give}`}
                    onClick={() => setGiving(p)}
                  >
                    {waitingCopy.give}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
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
                  {bed.occupant ? (
                    canRead ? (
                      <Link
                        href={`/app/ipd/admissions/${bed.occupant.admissionId}`}
                        className="type-small underline"
                      >
                        {bed.occupant.name}
                      </Link>
                    ) : (
                      <span className="type-small">{bed.occupant.name}</span>
                    )
                  ) : null}
                  {bed.occupant ? (
                    <span className="type-small text-muted-foreground">
                      {bed.occupant.ipNumber}
                    </span>
                  ) : null}
                  {bed.status === 'CLEANING' && canAllot ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`${bedName(ward.name, bed.bedNo, ward.beds.length)}: ${waitingCopy.cleaned}`}
                      onClick={() => void markCleaned(bed.id)}
                    >
                      {waitingCopy.cleaned}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {giving && board ? (
        <GiveBedDialog
          admissionId={giving.admissionId}
          patientName={giving.name}
          gender={giving.gender}
          onClose={() => setGiving(null)}
          onDone={() => {
            setGiving(null);
            void refresh();
          }}
        />
      ) : null}
    </div>
  );
}
