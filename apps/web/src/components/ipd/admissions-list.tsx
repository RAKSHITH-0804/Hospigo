'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { SelectField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { PageHeader } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { SearchBox } from '@/components/ui/search-box';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { bedName } from '@/lib/ipd/beds';
import { ipdGet } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { AdmissionList, AdmissionListItem, IpdDoctor } from '@/lib/ipd/types';
import { ABORTED_CODE, errorMessageFor } from '@/lib/patients/client';

/** How long the search waits after typing (milliseconds). */
const SEARCH_DELAY_MS = 250;

/** The admissions of the branch: in hospital, discharged or all; by doctor, category, name, IP or bed. */
export function AdmissionsList({
  initial,
  initialErrorCode,
  doctors,
  categories,
}: {
  initial: AdmissionList | null;
  initialErrorCode: string | null;
  doctors: IpdDoctor[];
  categories: { id: string; name: string }[];
}) {
  const copy = staffCopy.ipd.admissions;
  const paging = staffCopy.pagination;
  const [data, setData] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const [filter, setFilter] = useState({ status: 'in', doctorId: '', categoryId: '', q: '' });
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
      for (const key of ['doctorId', 'categoryId', 'q'] as const) {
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

  const columns: DataTableColumn<AdmissionListItem>[] = [
    { id: 'ip', header: copy.ipNumber, cell: (r) => r.ipNumber, nowrap: true },
    {
      id: 'patient',
      header: copy.patient,
      cell: (r) => (
        <Link href={`/app/ipd/admissions/${r.id}`} className="underline">
          {r.patientName}
          <span className="type-small text-muted-foreground"> {r.uhid}</span>
        </Link>
      ),
    },
    {
      id: 'bed',
      header: copy.bed,
      cell: (r) =>
        r.bed
          ? bedName(r.bed.wardName, r.bed.bedNo, r.bed.bedsInWard)
          : r.status === 'DISCHARGED' || r.status === 'CANCELLED'
            ? ''
            : copy.waitingBed,
    },
    {
      id: 'doctor',
      header: copy.consultant,
      cell: (r) => r.consultantName,
      hideOnPhone: true,
    },
    {
      id: 'admitted',
      header: copy.admitted,
      cell: (r) => formatDateAndTime(r.admittedAt),
      hideOnPhone: true,
    },
    { id: 'status', header: copy.status, cell: (r) => staffCopy.ipd.statuses[r.status] },
  ];

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="section-stack">
      <PageHeader title={copy.title} description={copy.description} />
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
      <div className="form-grid">
        <SearchBox
          label={copy.search}
          placeholder={copy.search}
          value={filter.q}
          onChange={(e) => change({ q: e.target.value })}
        />
        <SelectField
          label={copy.doctor}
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
      </div>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {data && data.items.length === 0 ? <p className="type-label">{copy.empty}</p> : null}
      {data && data.items.length > 0 ? (
        <DataTable<AdmissionListItem>
          ariaLabel={copy.title}
          columns={columns}
          rows={data.items}
          stackOnPhone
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
    </div>
  );
}
