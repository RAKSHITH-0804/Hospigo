'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { HqSection } from '@/components/admin/hq-section';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { staffCopy } from '@/config/staff-copy';
import { getTerms } from '@/lib/indigo/library';

const copy = staffCopy.admin.hq;
const defaults = staffCopy.terms.keys as Record<string, string>;
const KEYS = Object.keys(defaults);

type Row = { id: string; key: string };

/**
 * The words one hospital uses: the term, the standard wording and this hospital's own wording.
 * Read-only here; the Terminology page in the HQ menu edits them.
 */
export function HospitalTermsTable({
  hospitalId,
  canRead,
}: {
  hospitalId: string;
  canRead: boolean;
}) {
  const [items, setItems] = useState<Record<string, string> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!canRead) {
      return undefined;
    }
    let stopped = false;
    void getTerms(hospitalId).then((result) => {
      if (stopped) {
        return;
      }
      if (result.ok) {
        setItems(result.data.items);
      } else {
        setFailed(true);
      }
    });
    return () => {
      stopped = true;
    };
  }, [hospitalId, canRead]);

  const columns: DataTableColumn<Row>[] = [
    {
      id: 'term',
      header: copy.termsColTerm,
      cell: (r) => <span className="font-semibold">{r.key}</span>,
    },
    {
      id: 'default',
      labelOnPhone: true,
      header: copy.termsColDefault,
      cell: (r) => defaults[r.key],
    },
    {
      id: 'own',
      labelOnPhone: true,
      header: copy.termsColOwn,
      cell: (r) =>
        items?.[r.key] ? (
          <span className="type-label-strong">{items[r.key]}</span>
        ) : (
          <span className="type-small text-muted-foreground">{copy.termsSame}</span>
        ),
    },
  ];

  return (
    <HqSection title={copy.tabTerms} description={copy.termsDescription}>
      {!canRead ? (
        <p className="type-small text-muted-foreground">{copy.termsNoAccess}</p>
      ) : failed ? (
        <p role="alert" className="type-small">
          {copy.termsLoadError}
        </p>
      ) : items === null ? (
        <p role="status" className="type-small text-muted-foreground">
          {copy.termsLoading}
        </p>
      ) : (
        <DataTable<Row>
          stacksBelow="tight"
          caption={copy.termsCaption}
          rows={KEYS.map((key) => ({ id: key, key }))}
          columns={columns}
        />
      )}
      {canRead ? (
        <Link href="/admin/terminology" className="type-label underline">
          {copy.termsEdit}
        </Link>
      ) : null}
    </HqSection>
  );
}
