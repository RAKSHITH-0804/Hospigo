import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/states/empty-state';
import { DataTable } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { staffCopy } from '@/config/staff-copy';
import { formatDateTime } from '@/lib/format-datetime';
import type { HqActivityRow } from '@/lib/indigo/types';
import { fetchStaffOnServer } from '@/lib/patients/server';

const copy = staffCopy.admin.hq;

export const metadata: Metadata = { title: copy.activityTitle };

/** The HQ activity log: who in HQ changed what, in which hospital (HQ Admin only). */
export default async function ActivityPage() {
  const result = await fetchStaffOnServer<{ items: HqActivityRow[] }>('/indigo/activity');
  if (result.status !== 'ok') {
    return <Alert tone="warning">{staffCopy.admin.console.ownerOnly}</Alert>;
  }
  const rows = result.data.items;
  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.activityTitle} description={copy.activityHint} />
      {rows.length === 0 ? (
        <EmptyState title={copy.activityEmpty} />
      ) : (
        <DataTable<HqActivityRow>
          caption={copy.activityTitle}
          rows={rows}
          columns={[
            {
              id: 'when',
              header: copy.activityWhen,
              cell: (row) => formatDateTime(row.at),
              nowrap: true,
            },
            { id: 'who', header: copy.activityWho, cell: (row) => row.person ?? '-' },
            {
              id: 'where',
              header: copy.activityWhere,
              cell: (row) => row.hospital ?? '-',
              hideOnPhone: true,
            },
            { id: 'what', header: copy.activityWhat, cell: (row) => row.action },
          ]}
        />
      )}
    </div>
  );
}
