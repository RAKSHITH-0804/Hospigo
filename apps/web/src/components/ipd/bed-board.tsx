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
import { SearchBox } from '@/components/ui/search-box';
import { StatCard } from '@/components/ui/stat-card';
import { IpdCard } from '@/components/ipd/ipd-ui';
import { staffCopy } from '@/config/staff-copy';
import { ipdSend, loadBoard } from '@/lib/ipd/client';
import { bedName } from '@/lib/ipd/beds';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import { IPD_SETUP_HREF } from '@/lib/ipd/routes';
import { stayDay } from '@/lib/ipd/stay';
import type { BedBoard, BedStatus, BoardBed, BoardWard, WaitingPatient } from '@/lib/ipd/types';
import { formatDateAndTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';
import { genderLabel } from '@/lib/patients/format';

const STATUSES: readonly BedStatus[] = ['AVAILABLE', 'OCCUPIED', 'CLEANING'];

/** A card of the board: one ward, or the single rooms of one category together. */
type Block = {
  id: string;
  title: string;
  /** The accessible name: the ward, or the category of the rooms. */
  name: string;
  badge: string | null;
  beds: { ward: BoardWard; bed: BoardBed; label: string }[];
};

/** Wards of several beds get a card each; rooms of one bed share a card for their category. */
function blocksOf(wards: BoardWard[]): Block[] {
  const blocks: Block[] = [];
  const rooms = new Map<string, Block>();
  for (const ward of wards) {
    if (ward.beds.length > 1) {
      blocks.push({
        id: ward.id,
        title: `${ward.categoryName} · ${ward.name}`,
        name: ward.name,
        badge: ward.gender === 'ANYONE' ? null : (staffCopy.ipd.genders[ward.gender] ?? null),
        beds: ward.beds.map((bed) => ({
          ward,
          bed,
          label: fill(staffCopy.ipd.bedShort, { n: String(bed.bedNo) }),
        })),
      });
      continue;
    }
    let block = rooms.get(ward.categoryId);
    if (!block) {
      block = {
        id: `rooms-${ward.categoryId}`,
        title: ward.categoryName,
        name: ward.categoryName,
        badge: null,
        beds: [],
      };
      rooms.set(ward.categoryId, block);
      blocks.push(block);
    }
    block.beds.push(...ward.beds.map((bed) => ({ ward, bed, label: ward.name })));
  }
  return blocks;
}

/** Every ward and room of the branch with its beds: counts, search, categories and who waits. */
export function BedBoardScreen({
  initial,
  initialErrorCode,
  canSetup,
  canAllot = false,
  canRead = false,
  canAdmit = false,
  subtitle,
}: {
  initial: BedBoard | null;
  initialErrorCode: string | null;
  canSetup: boolean;
  /** ipd.beds.allot: give a bed to a waiting patient and mark a bed cleaned. */
  canAllot?: boolean;
  /** ipd.admissions.read: open a patient file from the board. */
  canRead?: boolean;
  /** ipd.admissions.create */
  canAdmit?: boolean;
  /** Branch and date. */
  subtitle?: string;
}) {
  const copy = staffCopy.ipd.board;
  const [board, setBoard] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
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
  const q = query.trim().toLowerCase();
  const has = (...texts: (string | undefined)[]) => texts.some((t) => t?.toLowerCase().includes(q));
  const blocks = blocksOf(
    (board?.wards ?? []).filter((w) => !chosen || w.categoryId === chosen),
  ).map((block) => ({
    ...block,
    shown: block.beds.filter(
      ({ ward, bed }) =>
        !q ||
        has(
          bed.occupant?.name,
          bed.occupant?.ipNumber,
          ward.categoryName,
          bedName(ward.name, bed.bedNo, ward.beds.length),
        ),
    ),
  }));
  const shown = blocks.filter((b) => b.shown.length > 0);
  const waiting = (board?.waiting ?? []).filter((p) => !q || has(p.name, p.ipNumber, p.uhid));
  const allBeds = (board?.wards ?? []).flatMap((w) => w.beds);
  const count = (status: BedStatus) => allBeds.filter((b) => b.status === status).length;

  return (
    <div className="section-stack">
      <PageHeader
        title={copy.title}
        description={subtitle ?? copy.description}
        actions={
          <>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void refresh()}>
              {copy.refresh}
            </Button>
            {canAdmit ? (
              <Link href="/app/ipd/admissions/new" className={buttonVariants()}>
                {copy.newAdmission}
              </Link>
            ) : null}
          </>
        }
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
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
      {board && board.wards.length > 0 ? (
        <div className="stat-grid">
          <StatCard label={copy.total} value={allBeds.length} />
          <StatCard label={copy.occupied} value={count('OCCUPIED')} />
          <StatCard label={copy.available} value={count('AVAILABLE')} />
          <StatCard label={copy.cleaning} value={count('CLEANING')} />
        </div>
      ) : null}
      {board && (board.wards.length > 0 || board.waiting.length > 0) ? (
        <div className="ipd-with-column">
          <div className="ipd-side">
            <div className="kit-toolbar">
              {board.categories.length > 1 ? (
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
              <SearchBox
                label={copy.search}
                placeholder={copy.search}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {q && shown.length === 0 && waiting.length === 0 ? (
              <p className="type-label">{copy.noMatch}</p>
            ) : null}
            <div className="ipd-ward-grid">
              {shown.map((block) => (
                <section key={block.id} className="form-card" aria-label={block.name}>
                  <div className="form-card-head">
                    <div className="cluster">
                      <h2 className="type-label-strong">{block.title}</h2>
                      {block.badge ? <Badge variant="neutral">{block.badge}</Badge> : null}
                    </div>
                    <span className="type-small text-muted-foreground">
                      {fill(copy.inUse, {
                        n: String(block.beds.filter((b) => b.bed.status === 'OCCUPIED').length),
                        total: String(block.beds.length),
                      })}
                    </span>
                  </div>
                  <ul className="ipd-bed-grid">
                    {block.shown.map(({ ward, bed, label }) => (
                      <li key={bed.id} className="ipd-bed" data-status={bed.status}>
                        <span className="type-label-strong">{label}</span>
                        {ward.beds.length === 1 && ward.gender !== 'ANYONE' ? (
                          <span className="type-small">{staffCopy.ipd.genders[ward.gender]}</span>
                        ) : null}
                        {bed.occupant ? (
                          <>
                            <span className="visually-hidden">
                              {staffCopy.ipd.bedStatus[bed.status]}
                            </span>
                            {canRead ? (
                              <Link
                                href={`/app/ipd/admissions/${bed.occupant.admissionId}`}
                                className="type-small underline"
                              >
                                {bed.occupant.name}
                              </Link>
                            ) : (
                              <span className="type-small">{bed.occupant.name}</span>
                            )}
                            <span className="type-small text-muted-foreground">
                              {bed.occupant.ipNumber} ·{' '}
                              {fill(copy.day, { n: String(stayDay(bed.occupant.admittedAt)) })}
                            </span>
                            {bed.occupant.billAlert ? (
                              <Badge variant="warning">{staffCopy.ipd.money.billAlert}</Badge>
                            ) : null}
                          </>
                        ) : (
                          <span className="type-small">{staffCopy.ipd.bedStatus[bed.status]}</span>
                        )}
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
          </div>
          <div className="ipd-side ipd-first">
            {canRead || board.waiting.length > 0 ? (
              <IpdCard title={fill(copy.waitingTitle, { n: String(board.waiting.length) })}>
                {board.waiting.length === 0 ? (
                  <p className="type-small text-muted-foreground">{copy.nobodyWaiting}</p>
                ) : (
                  <ul className="row-list">
                    {waiting.map((p) => (
                      <li key={p.admissionId} className="ipd-bed">
                        <span className="cluster">
                          <span className="type-label-strong">{p.name}</span>
                          {p.gender ? (
                            <span className="type-small">{genderLabel(p.gender)}</span>
                          ) : null}
                          {p.billAlert ? (
                            <Badge variant="warning">{staffCopy.ipd.money.billAlert}</Badge>
                          ) : null}
                        </span>
                        <span className="type-small text-muted-foreground">
                          {fill(copy.waitingNumbers, { ip: p.ipNumber, id: p.uhid })}
                        </span>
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
                )}
              </IpdCard>
            ) : null}
            <IpdCard title={copy.legend}>
              <ul className="row-list">
                {STATUSES.map((status) => (
                  <li key={status} className="cluster">
                    <span aria-hidden="true" className="ipd-bed ipd-swatch" data-status={status} />
                    <span className="type-small">{staffCopy.ipd.bedStatus[status]}</span>
                  </li>
                ))}
              </ul>
              {canRead ? null : (
                <p className="type-small text-muted-foreground">{copy.namesNote}</p>
              )}
            </IpdCard>
          </div>
        </div>
      ) : null}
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
