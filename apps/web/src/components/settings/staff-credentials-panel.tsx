'use client';

import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { staffCopy } from '@/config/staff-copy';
import { patientsApi } from '@/lib/patients/client';

const copy = staffCopy.imports.credentials;

type Credential = {
  name: string;
  email: string;
  staffCode: string;
  role: string;
  password: string;
};
type Row = Credential & { id: string };

/** A cell of a CSV file: quoted, and a leading = + - @ made harmless (a spreadsheet must never run a name as a formula). */
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * The one-time passwords of an uploaded staff list. They are asked for ONCE, kept only in this page's memory, and
 * can be saved to a file from here while the page is open. Leaving the page loses them: the server shows them once.
 */
export function StaffCredentialsPanel({ base, batchId }: { base: string; batchId: string }) {
  const [state, setState] = useState<'idle' | 'loading' | 'shown' | 'gone'>('idle');
  const [items, setItems] = useState<Credential[]>([]);

  async function reveal() {
    setState('loading');
    const result = await patientsApi<{ items: Credential[] }>(
      `${base}/${encodeURIComponent(batchId)}/credentials`,
      { method: 'POST', body: {} },
    );
    if (result.ok) {
      setItems(result.data.items);
      setState('shown');
    } else {
      setState('gone');
    }
  }

  function download() {
    const header = [
      copy.columns.name,
      copy.columns.email,
      copy.columns.code,
      copy.columns.role,
      copy.columns.password,
    ];
    const lines = [header, ...items.map((i) => [i.name, i.email, i.staffCode, i.role, i.password])];
    const blob = new Blob([lines.map((l) => l.map(csvCell).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = copy.fileName;
    link.click();
    URL.revokeObjectURL(url);
  }

  const columns: DataTableColumn<Row>[] = [
    { id: 'name', header: copy.columns.name, cell: (r) => r.name },
    { id: 'email', header: copy.columns.email, cell: (r) => r.email },
    {
      id: 'code',
      header: copy.columns.code,
      nowrap: true,
      hideOnPhone: true,
      cell: (r) => r.staffCode,
    },
    { id: 'role', header: copy.columns.role, hideOnPhone: true, cell: (r) => r.role },
    {
      id: 'password',
      header: copy.columns.password,
      nowrap: true,
      cell: (r) => <code className="type-label-strong">{r.password}</code>,
    },
  ];

  return (
    <section className="section-stack" aria-label={copy.title} data-testid="staff-credentials">
      <h3 className="type-section-title">{copy.title}</h3>
      <p className="type-small text-muted-foreground">{copy.hint}</p>
      {state === 'idle' || state === 'loading' ? (
        <div>
          <Button type="button" onClick={() => void reveal()} disabled={state === 'loading'}>
            {state === 'loading' ? copy.showing : copy.show}
          </Button>
        </div>
      ) : null}
      {state === 'gone' ? <Alert tone="warning">{copy.gone}</Alert> : null}
      {state === 'shown' ? (
        items.length === 0 ? (
          <p className="type-label text-muted-foreground">{copy.none}</p>
        ) : (
          <>
            <DataTable<Row>
              caption={copy.title}
              rows={items.map((i) => ({ ...i, id: i.email }))}
              columns={columns}
            />
            <div>
              <Button type="button" variant="outline" onClick={download}>
                {copy.download}
              </Button>
            </div>
          </>
        )
      ) : null}
    </section>
  );
}
