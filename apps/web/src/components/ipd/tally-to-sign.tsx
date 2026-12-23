'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { IpdCard } from '@/components/ipd/ipd-ui';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { staffCopy } from '@/config/staff-copy';
import { dayMonth } from '@/lib/format-datetime';
import { bedName } from '@/lib/ipd/beds';
import { ipdGet, ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { UnsignedDay, UnsignedTally } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';

/** "1 visit, ECG", with "take back" where the signature takes something off. */
function itemsOf(day: UnsignedDay): string {
  const copy = staffCopy.ipd.tally;
  return day.entries
    .map((e) => {
      const what =
        e.kind === 'VISIT'
          ? fill(e.quantity === 1 ? copy.visitOne : copy.visitMany, { n: String(e.quantity) })
          : `${e.itemName ?? ''}${e.quantity > 1 ? ` × ${e.quantity}` : ''}`;
      return e.reversal ? fill(staffCopy.ipd.money.reversalOf, { what }) : what;
    })
    .join(', ');
}

/** The doctor's own entries waiting for a signature, one row for each patient and day. */
export function TallyToSign({
  initial,
  initialErrorCode,
  canOpenFiles,
}: {
  initial: UnsignedTally | null;
  initialErrorCode: string | null;
  /** ipd.admissions.read: the patient's name links to the file. */
  canOpenFiles: boolean;
}) {
  const copy = staffCopy.ipd.tally;
  const [list, setList] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const [signing, setSigning] = useState(false);
  const busy = useRef(false);

  async function reload() {
    const result = await ipdGet<UnsignedTally>('tally/unsigned');
    if (result.ok) setList(result.data);
    else setError(ipdErrorMessage(result));
  }

  async function sign(entryIds: string[]) {
    if (busy.current) return;
    busy.current = true;
    setSigning(true);
    setError(null);
    const result = await ipdSend('POST', 'tally/sign', { entryIds });
    if (!result.ok) setError(ipdErrorMessage(result));
    await reload();
    busy.current = false;
    setSigning(false);
  }

  const days = list?.days.map((d) => ({ ...d, id: `${d.admissionId}|${d.date}` })) ?? [];

  return (
    <div className="section-stack">
      <PageHeader title={copy.toSignTitle} description={copy.toSignHint} />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {list && !list.doctor ? <Alert tone="info">{copy.notDoctor}</Alert> : null}
      {list?.doctor ? (
        <IpdCard title={copy.toSignTitle}>
          {days.length === 0 ? (
            <p className="type-label">{copy.nothingToSign}</p>
          ) : (
            <DataTable<UnsignedDay & { id: string }>
              ariaLabel={copy.toSignTitle}
              stackOnPhone
              rows={days}
              columns={[
                {
                  id: 'patient',
                  header: copy.patient,
                  cell: (d) => (
                    <>
                      {canOpenFiles ? (
                        <Link href={`/app/ipd/admissions/${d.admissionId}`} className="underline">
                          {d.patientName}
                        </Link>
                      ) : (
                        <span>{d.patientName}</span>
                      )}
                      <span className="type-small text-muted-foreground"> {d.ipNumber}</span>
                    </>
                  ),
                },
                {
                  id: 'bed',
                  header: copy.bed,
                  cell: (d) =>
                    d.bed ? bedName(d.bed.wardName, d.bed.bedNo, d.bed.bedsInWard) : '',
                },
                { id: 'day', header: copy.day, nowrap: true, cell: (d) => dayMonth(d.date) },
                { id: 'items', header: copy.items, cell: itemsOf },
                {
                  id: 'sign',
                  header: copy.action,
                  align: 'end',
                  cell: (d) => (
                    <Button
                      type="button"
                      size="sm"
                      disabled={signing}
                      aria-label={`${copy.sign} ${d.patientName} ${dayMonth(d.date)}`}
                      onClick={() => void sign(d.entries.map((e) => e.id))}
                    >
                      {copy.sign}
                    </Button>
                  ),
                },
              ]}
            />
          )}
          {days.length > 1 ? (
            <div>
              <Button
                type="button"
                variant="outline"
                disabled={signing}
                className="touch-target"
                onClick={() => void sign(days.flatMap((d) => d.entries.map((e) => e.id)))}
              >
                {copy.signAll}
              </Button>
            </div>
          ) : null}
        </IpdCard>
      ) : null}
    </div>
  );
}
