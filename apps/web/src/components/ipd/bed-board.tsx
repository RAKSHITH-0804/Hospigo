'use client';

import Link from 'next/link';
import { Activity, BedDouble, Clock, Plus, RefreshCw } from 'lucide-react';
import { useRef, useState } from 'react';
import { GiveBedDialog } from '@/components/ipd/bed-dialogs';
import { EmptyState } from '@/components/states/empty-state';
import { ActionList } from '@/components/ui/action-list';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { PageHeader } from '@/components/ui/page-header';
import { Panel, PanelLink } from '@/components/ui/panel';
import { PersonCell } from '@/components/ui/person-cell';
import { SearchBox } from '@/components/ui/search-box';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { TableFooter } from '@/components/ui/table-footer';
import { Workspace } from '@/components/ui/workspace';
import { staffCopy } from '@/config/staff-copy';
import { ipdGet, ipdSend, loadBoard } from '@/lib/ipd/client';
import { bedName } from '@/lib/ipd/beds';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import { IPD_SETUP_HREF } from '@/lib/ipd/routes';
import { stayDay } from '@/lib/ipd/stay';
import type {
  AdmissionList,
  AdmissionListItem,
  AdmissionStatus,
  BedBoard,
  BedStatus,
  BoardBed,
  BoardWard,
  WaitingPatient,
} from '@/lib/ipd/types';
import { formatDateAndTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';
import { genderLabel } from '@/lib/patients/format';

const STATUSES: readonly BedStatus[] = ['AVAILABLE', 'OCCUPIED', 'CLEANING'];

const BED_TONE: Record<BedStatus, BadgeVariant> = {
  AVAILABLE: 'success',
  OCCUPIED: 'info',
  CLEANING: 'warning',
};

const ADMISSION_TONE: Record<AdmissionStatus, BadgeVariant> = {
  ADMITTED: 'info',
  DISCHARGE_REQUESTED: 'warning',
  DISCHARGED: 'neutral',
  CANCELLED: 'danger',
};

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

/** Who is in the hospital now, under the board. The bed is the board's own, so it is never behind. */
function CurrentAdmissions({ list, board }: { list: AdmissionList; board: BedBoard }) {
  const copy = staffCopy.ipd.board;
  const words = staffCopy.ipd.admissions;
  const bedByAdmission = new Map<string, string>();
  for (const ward of board.wards) {
    for (const bed of ward.beds) {
      if (bed.occupant) {
        bedByAdmission.set(
          bed.occupant.admissionId,
          bedName(ward.name, bed.bedNo, ward.beds.length),
        );
      }
    }
  }
  const waiting = new Set(board.waiting.map((p) => p.admissionId));
  const rows = list.items;
  return (
    <Panel
      title={copy.current}
      table
      action={<PanelLink href="/app/ipd/admissions">{words.title}</PanelLink>}
    >
      {rows.length === 0 ? (
        <p className="type-label">{words.empty}</p>
      ) : (
        <DataTable<AdmissionListItem>
          ariaLabel={copy.current}
          stackOnPhone
          stacksBelow="medium"
          rows={rows}
          columns={[
            { id: 'ip', header: words.ipNumber, nowrap: true, cell: (r) => r.ipNumber },
            {
              id: 'patient',
              header: words.patient,
              cell: (r) => <PersonCell id={r.id} name={r.patientName} detail={r.uhid} />,
            },
            {
              id: 'bed',
              header: words.bed,
              cell: (r) => bedByAdmission.get(r.id) ?? (waiting.has(r.id) ? words.waitingBed : ''),
            },
            { id: 'doctor', header: words.consultant, cell: (r) => r.consultantName },
            {
              id: 'status',
              header: words.status,
              cell: (r) =>
                waiting.has(r.id) ? (
                  <Badge variant="warning">{words.waitingBed}</Badge>
                ) : (
                  <Badge variant={ADMISSION_TONE[r.status]}>
                    {staffCopy.ipd.statuses[r.status]}
                  </Badge>
                ),
            },
            {
              id: 'open',
              header: copy.action,
              align: 'end',
              cell: (r) => (
                <Link
                  href={`/app/ipd/admissions/${r.id}`}
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  aria-label={`${copy.openFile} ${r.ipNumber}`}
                >
                  {copy.openFile}
                </Link>
              ),
            },
          ]}
        />
      )}
      {list.total > rows.length ? (
        <TableFooter
          summary={fill(copy.currentMore, {
            shown: String(rows.length),
            total: String(list.total),
          })}
        />
      ) : null}
    </Panel>
  );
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
  current = null,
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
  /** The admissions in hospital now; null without ipd.admissions.read. */
  current?: AdmissionList | null;
}) {
  const copy = staffCopy.ipd.board;
  const [board, setBoard] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [list, setList] = useState(current);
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
    const [result, admissions] = await Promise.all([
      loadBoard(),
      current ? ipdGet<AdmissionList>('admissions?status=in&page=1') : null,
    ]);
    setBusy(false);
    if (admissions?.ok) setList(admissions.data);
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
        (!status || bed.status === status) &&
        (!q ||
          has(
            bed.occupant?.name,
            bed.occupant?.ipNumber,
            ward.categoryName,
            bedName(ward.name, bed.bedNo, ward.beds.length),
          )),
    ),
  }));
  const shown = blocks.filter((b) => b.shown.length > 0);
  const waiting = (board?.waiting ?? []).filter((p) => !q || has(p.name, p.ipNumber, p.uhid));
  const allBeds = (board?.wards ?? []).flatMap((w) => w.beds);
  const count = (status: BedStatus) => allBeds.filter((b) => b.status === status).length;
  const inCategory = (board?.wards ?? [])
    .filter((w) => !chosen || w.categoryId === chosen)
    .flatMap((w) => w.beds);
  const tabCount = (value: BedStatus) => inCategory.filter((b) => b.status === value).length;
  const occupiedShare = allBeds.length ? Math.round((count('OCCUPIED') / allBeds.length) * 100) : 0;
  const toClean = (board?.wards ?? []).flatMap((ward) =>
    ward.beds
      .filter((bed) => bed.status === 'CLEANING')
      .map((bed) => ({ id: bed.id, name: bedName(ward.name, bed.bedNo, ward.beds.length) })),
  );

  return (
    <div className="section-stack">
      <PageHeader
        title={copy.title}
        description={subtitle ?? copy.description}
        actions={
          <>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void refresh()}>
              <RefreshCw aria-hidden="true" />
              {copy.refresh}
            </Button>
            {canAdmit ? (
              <Link href="/app/ipd/admissions/new" className={buttonVariants()}>
                <Plus aria-hidden="true" />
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
        <StatRow>
          <StatCard icon={<BedDouble />} label={copy.total} value={allBeds.length} />
          <StatCard
            icon={<BedDouble />}
            tone="rose"
            label={copy.occupied}
            value={count('OCCUPIED')}
            hint={fill(copy.shareOccupied, { n: String(occupiedShare) })}
          />
          <StatCard
            icon={<BedDouble />}
            tone="green"
            label={copy.available}
            value={count('AVAILABLE')}
          />
          <StatCard
            icon={<Activity />}
            tone="amber"
            label={copy.cleaning}
            value={count('CLEANING')}
          />
          <StatCard
            icon={<Clock />}
            tone="amber"
            label={staffCopy.ipd.dashboard.waiting}
            value={board.waiting.length}
          />
        </StatRow>
      ) : null}
      {board && (board.wards.length > 0 || board.waiting.length > 0) ? (
        <Workspace layout="main-side">
          <Panel
            title={copy.census}
            className="ipd-census"
            action={
              board.categories.length > 1 ? (
                <div className="ipd-census-select">
                  <SelectField
                    label={copy.filterLabel}
                    hideLabel
                    value={chosen}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option value="">{copy.all}</option>
                    {board.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </SelectField>
                </div>
              ) : null
            }
          >
            <FilterTabs
              label={copy.statusFilterLabel}
              value={status}
              onChange={setStatus}
              items={[
                { value: '', label: staffCopy.ipd.admissions.filterAll, count: inCategory.length },
                { value: 'OCCUPIED', label: copy.occupied, count: tabCount('OCCUPIED') },
                { value: 'AVAILABLE', label: copy.available, count: tabCount('AVAILABLE') },
                { value: 'CLEANING', label: copy.cleaning, count: tabCount('CLEANING') },
              ]}
            />
            <div className="ipd-tools">
              <SearchBox
                label={copy.search}
                placeholder={copy.search}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {(q || status) && shown.length === 0 && (!q || waiting.length === 0) ? (
              <p className="type-label">{copy.noMatch}</p>
            ) : null}
            {shown.map((block) => (
              <section key={block.id} className="ipd-ward" aria-label={block.name}>
                <div className="ipd-ward-head">
                  <div className="cluster">
                    <h3>{block.title}</h3>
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
                      <span className="ipd-bed-top">
                        <span className="type-label-strong">{label}</span>
                        <Badge variant={BED_TONE[bed.status]}>
                          {staffCopy.ipd.bedStatus[bed.status]}
                        </Badge>
                      </span>
                      {ward.beds.length === 1 && ward.gender !== 'ANYONE' ? (
                        <span className="type-small">{staffCopy.ipd.genders[ward.gender]}</span>
                      ) : null}
                      {bed.occupant ? (
                        <>
                          {canRead ? (
                            <Link
                              href={`/app/ipd/admissions/${bed.occupant.admissionId}`}
                              className="ui-name-link touch-target"
                            >
                              {bed.occupant.name}
                            </Link>
                          ) : (
                            <span className="type-label-strong">{bed.occupant.name}</span>
                          )}
                          <span className="ipd-bed-meta text-muted-foreground">
                            {bed.occupant.ipNumber} ·{' '}
                            {fill(copy.day, { n: String(stayDay(bed.occupant.admittedAt)) })}
                          </span>
                          {bed.occupant.billAlert ? (
                            <Badge variant="warning">{staffCopy.ipd.money.billAlert}</Badge>
                          ) : null}
                        </>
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
            <ul className="ipd-legend" aria-label={copy.legend}>
              {STATUSES.map((value) => (
                <li key={value}>
                  <span aria-hidden="true" className="ipd-bed ipd-swatch" data-status={value} />
                  <span className="type-small">{staffCopy.ipd.bedStatus[value]}</span>
                </li>
              ))}
            </ul>
            {canRead ? null : <p className="type-small text-muted-foreground">{copy.namesNote}</p>}
          </Panel>
          <div className="ipd-side">
            {canRead || board.waiting.length > 0 ? (
              <Panel title={fill(copy.waitingTitle, { n: String(board.waiting.length) })}>
                {board.waiting.length === 0 ? (
                  <EmptyState compact title={copy.nobodyWaiting} />
                ) : (
                  <ul className="ipd-waiting-list">
                    {waiting.map((p) => (
                      <li key={p.admissionId} className="ipd-waiting">
                        <PersonCell
                          id={p.admissionId}
                          name={p.name}
                          detail={p.gender ? genderLabel(p.gender) : undefined}
                        />
                        {p.billAlert ? (
                          <Badge variant="warning">{staffCopy.ipd.money.billAlert}</Badge>
                        ) : null}
                        <div className="ipd-waiting-foot">
                          <span>
                            <span className="type-small text-muted-foreground">
                              {fill(copy.waitingNumbers, { ip: p.ipNumber, id: p.uhid })}
                            </span>
                            <span className="type-small text-muted-foreground">
                              {fill(waitingCopy.since, { date: formatDateAndTime(p.admittedAt) })}
                            </span>
                          </span>
                          {canAllot ? (
                            <Button
                              type="button"
                              size="sm"
                              aria-label={`${p.name}: ${waitingCopy.give}`}
                              onClick={() => setGiving(p)}
                            >
                              <BedDouble aria-hidden="true" />
                              {waitingCopy.give}
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            ) : null}
            {toClean.length > 0 ? (
              <Panel title={fill(copy.cleanTitle, { n: String(toClean.length) })}>
                <ActionList
                  items={toClean.map((bed) => ({
                    key: bed.id,
                    icon: <BedDouble />,
                    tone: 'amber',
                    text: bed.name,
                    action: canAllot ? (
                      <button
                        type="button"
                        className="ui-panel-link touch-target"
                        aria-label={`${waitingCopy.cleaned}: ${bed.name}`}
                        onClick={() => void markCleaned(bed.id)}
                      >
                        {waitingCopy.cleaned}
                      </button>
                    ) : undefined,
                  }))}
                />
              </Panel>
            ) : null}
          </div>
        </Workspace>
      ) : null}
      {board && list ? <CurrentAdmissions list={list} board={board} /> : null}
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
