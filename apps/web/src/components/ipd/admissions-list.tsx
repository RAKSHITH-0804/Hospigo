'use client';

import Link from 'next/link';
import { Banknote, BedDouble, Clock, Plus, ShieldCheck, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { PageHeader } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { Panel } from '@/components/ui/panel';
import { SearchBox } from '@/components/ui/search-box';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { TwoLine } from '@/components/ui/two-line';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatClock, formatDate } from '@/lib/format-datetime';
import { bedName } from '@/lib/ipd/beds';
import { ipdGet } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import { stayDay } from '@/lib/ipd/stay';
import { fill } from '@/lib/opd/clinical-format';
import type {
  AdmissionList,
  AdmissionListItem,
  AdmissionStatus,
  IpdCounts,
  IpdDoctor,
} from '@/lib/ipd/types';
import { ABORTED_CODE, errorMessageFor } from '@/lib/patients/client';

const STATUS_TONE: Record<AdmissionStatus, BadgeVariant> = {
  ADMITTED: 'info',
  DISCHARGE_REQUESTED: 'warning',
  DISCHARGED: 'neutral',
  CANCELLED: 'danger',
};

/** How long the search waits after typing (milliseconds). */
const SEARCH_DELAY_MS = 250;

/** The admissions of the branch: in hospital, discharged or all; by doctor, category, name, IP or bed. */
export function AdmissionsList({
  initial,
  initialErrorCode,
  doctors,
  categories,
  counts = null,
  subtitle,
  canAdmit = false,
}: {
  initial: AdmissionList | null;
  initialErrorCode: string | null;
  doctors: IpdDoctor[];
  categories: { id: string; name: string }[];
  /** Null without ipd.board.read: those tiles are left out. */
  counts?: IpdCounts | null;
  /** The branch. */
  subtitle?: string;
  /** ipd.admissions.create */
  canAdmit?: boolean;
}) {
  const copy = staffCopy.ipd.admissions;
  const paging = staffCopy.pagination;
  const [data, setData] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const [filter, setFilter] = useState({
    status: 'in',
    doctorId: '',
    categoryId: '',
    billing: '',
    q: '',
  });
  const [page, setPage] = useState(1);
  const untouched = useRef(initial !== null);

  useEffect(() => {
    // the first view came with the page
    if (untouched.current) {
      untouched.current = false;
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ status: filter.status, page: String(page) });
      for (const key of ['doctorId', 'categoryId', 'billing', 'q'] as const) {
        if (filter[key]) params.set(key, filter[key]);
      }
      void ipdGet<AdmissionList>(`admissions?${params}`, controller.signal).then((result) => {
        if (result.ok) {
          setData(result.data);
          setError(null);
        } else if (result.code !== ABORTED_CODE) {
          setError(ipdErrorMessage(result));
        }
      });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [filter, page]);

  function change(next: Partial<typeof filter>) {
    setFilter((f) => ({ ...f, ...next }));
    setPage(1);
  }

  const bedOf = (r: AdmissionListItem) =>
    r.bed
      ? bedName(r.bed.wardName, r.bed.bedNo, r.bed.bedsInWard)
      : r.status === 'DISCHARGED' || r.status === 'CANCELLED'
        ? ''
        : copy.waitingBed;
  // only the person is bold in a row (the design): the rest is plain with a quiet second line
  const lines = (main: string, quiet?: string) => (
    <span className="ui-two-line">
      <span>{main}</span>
      {quiet ? <small className="ipd-admitted-time">{quiet}</small> : null}
    </span>
  );
  const admittedOf = (r: AdmissionListItem) =>
    lines(
      formatDate(r.admittedAt),
      [
        formatClock(new Date(r.admittedAt)),
        r.status === 'ADMITTED' || r.status === 'DISCHARGE_REQUESTED'
          ? fill(copy.day, { n: String(stayDay(r.admittedAt)) })
          : '',
      ]
        .filter(Boolean)
        .join(' · '),
    );

  const columns: DataTableColumn<AdmissionListItem>[] = [
    {
      id: 'ip',
      header: copy.ipNumber,
      nowrap: true,
      cell: (r) => (
        <Link href={`/app/ipd/admissions/${r.id}`} className="ui-name-link">
          {r.ipNumber}
        </Link>
      ),
    },
    {
      id: 'patient',
      header: copy.patient,
      cell: (r) => <TwoLine primary={r.patientName} secondary={r.uhid} />,
    },
    { id: 'admitted', header: copy.admitted, cell: admittedOf, hideOnPhone: true },
    {
      id: 'bed',
      header: copy.bed,
      cell: (r) => (r.bed ? lines(bedOf(r), r.bed.categoryName) : bedOf(r)),
    },
    {
      id: 'doctor',
      header: copy.consultant,
      cell: (r) => r.consultantName,
      hideOnPhone: true,
    },
    {
      id: 'billing',
      header: copy.billing,
      nowrap: true,
      cell: (r) => (
        <Badge variant={r.insured ? 'info' : 'neutral'}>
          {r.insured ? staffCopy.ipd.admit.insurance : staffCopy.ipd.admit.selfPay}
        </Badge>
      ),
    },
    // the money column only comes with the right to see charges
    ...(initial?.depositsHeldPaise === undefined
      ? []
      : [
          {
            id: 'deposit',
            header: copy.deposit,
            labelOnPhone: true,
            align: 'end' as const,
            cell: (r: AdmissionListItem) => (r.depositPaise ? formatPaise(r.depositPaise) : ''),
          },
        ]),
    {
      id: 'status',
      header: copy.status,
      nowrap: true,
      cell: (r) => (
        <span className="ipd-badges">
          {/* admitted without a bed reads as waiting, as on the bed board */}
          {r.status === 'ADMITTED' && !r.bed ? (
            <Badge variant="warning">{copy.waitingBed}</Badge>
          ) : (
            <Badge variant={STATUS_TONE[r.status]}>{staffCopy.ipd.statuses[r.status]}</Badge>
          )}
          {r.billAlert ? <Badge variant="warning">{staffCopy.ipd.money.billAlert}</Badge> : null}
        </span>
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
          aria-label={`${copy.open} ${r.ipNumber}`}
        >
          {copy.open}
        </Link>
      ),
    },
  ];

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="section-stack">
      <PageHeader
        title={copy.title}
        description={subtitle ? `${subtitle} · ${copy.description}` : copy.description}
        actions={
          canAdmit ? (
            <Link href="/app/ipd/admissions/new" className={buttonVariants()}>
              <Plus aria-hidden="true" />
              {copy.newAdmission}
            </Link>
          ) : null
        }
      />
      <StatRow>
        {initial ? (
          <StatCard icon={<BedDouble />} label={copy.inHospitalNow} value={initial.total} />
        ) : null}
        {counts ? (
          <StatCard icon={<Users />} label={copy.admittedToday} value={counts.admittedToday} />
        ) : null}
        {counts ? (
          <StatCard icon={<Clock />} tone="amber" label={copy.waiting} value={counts.waiting} />
        ) : null}
        {initial ? (
          <StatCard
            icon={<ShieldCheck />}
            tone="violet"
            label={copy.insured}
            value={initial.insuredInHospital}
          />
        ) : null}
        {initial?.depositsHeldPaise !== undefined ? (
          <StatCard
            icon={<Banknote />}
            tone="green"
            money
            label={copy.depositsHeld}
            value={formatPaise(initial.depositsHeldPaise)}
          />
        ) : null}
      </StatRow>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Panel title={copy.title} table className="ipd-list">
        <FilterTabs
          label={copy.statusLabel}
          value={filter.status}
          onChange={(status) => change({ status })}
          items={[
            { value: 'in', label: copy.filterIn },
            { value: 'discharged', label: copy.filterDischarged },
            { value: 'all', label: copy.filterAll },
          ]}
        />
        <div className="ipd-tools">
          <SelectField
            label={copy.doctor}
            hideLabel
            value={filter.doctorId}
            onChange={(e) => change({ doctorId: e.target.value })}
          >
            <option value="">{copy.allDoctors}</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SelectField>
          {categories.length > 0 ? (
            <SelectField
              label={copy.category}
              hideLabel
              value={filter.categoryId}
              onChange={(e) => change({ categoryId: e.target.value })}
            >
              <option value="">{copy.allCategories}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
          ) : null}
          <SelectField
            label={copy.billing}
            hideLabel
            value={filter.billing}
            onChange={(e) => change({ billing: e.target.value })}
          >
            <option value="">{copy.allBilling}</option>
            <option value="insurance">{staffCopy.ipd.admit.insurance}</option>
            <option value="selfpay">{staffCopy.ipd.admit.selfPay}</option>
          </SelectField>
          <SearchBox
            label={copy.search}
            placeholder={copy.searchHint}
            value={filter.q}
            onChange={(e) => change({ q: e.target.value })}
          />
        </div>
        {data && data.items.length === 0 ? <p className="type-label">{copy.empty}</p> : null}
        {data && data.items.length > 0 ? (
          <DataTable<AdmissionListItem>
            ariaLabel={copy.title}
            columns={columns}
            rows={data.items}
            stackOnPhone
            stacksBelow="wide"
          />
        ) : null}
        {data && data.total > data.pageSize ? (
          <Pagination
            page={data.page}
            totalPages={totalPages}
            total={data.total}
            previousLabel={paging.previous}
            nextLabel={paging.next}
            pageOfLabel={paging.pageOf}
            totalLabel={paging.total}
            onPrevious={() => setPage((p) => Math.max(p - 1, 1))}
            onNext={() => setPage((p) => Math.min(p + 1, totalPages))}
          />
        ) : null}
      </Panel>
    </div>
  );
}
