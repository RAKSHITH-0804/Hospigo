'use client';

import { ArrowLeft, FileSignature, Users } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { IpdCard } from '@/components/ipd/ipd-ui';
import { SIGN_AT_ONCE } from '@/components/ipd/tally-section';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { staffCopy } from '@/config/staff-copy';
import { dayMonth } from '@/lib/format-datetime';
import { bedName } from '@/lib/ipd/beds';
import { ipdGet, ipdSend } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import type { UnsignedDay, UnsignedTally, VisitingPatients } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';

/** "1 visit, ECG"; a take back says so and why. */
function itemsOf(day: UnsignedDay): string {
  const copy = staffCopy.ipd.tally;
  return day.entries
    .map((e) => {
      const what =
        e.kind === 'VISIT'
          ? fill(e.quantity === 1 ? copy.visitOne : copy.visitMany, { n: String(e.quantity) })
          : `${e.itemName ?? ''}${e.quantity > 1 ? ` × ${e.quantity}` : ''}`;
      return e.reversal
        ? fill(copy.takeBackLine, {
            what: fill(staffCopy.ipd.money.reversalOf, { what }),
            reason: e.reason ?? '',
          })
        : what;
    })
    .join(', ');
}

type SignRow = UnsignedDay & { id: string; takeBack: boolean };

/** One row for what is to be charged and one for what is to be taken off, so neither hides the other. */
function rowsOf(days: UnsignedDay[]): SignRow[] {
  return days.flatMap((d) =>
    [false, true].flatMap((takeBack) => {
      const entries = d.entries.filter((e) => e.reversal === takeBack);
      return entries.length > 0
        ? [{ ...d, entries, takeBack, id: `${d.admissionId}|${d.date}|${takeBack}` }]
        : [];
    }),
  );
}

/** The doctor's own entries waiting for a signature, one row for each patient and day. */
export function TallyToSign({
  initial,
  initialErrorCode,
  canOpenFiles,
  patients = null,
}: {
  initial: UnsignedTally | null;
  initialErrorCode: string | null;
  /** ipd.admissions.read: the patient's name links to the file. */
  canOpenFiles: boolean;
  /** A visiting doctor's login only: their own patients in this branch. */
  patients?: VisitingPatients['items'] | null;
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
    const result = await ipdSend('POST', 'tally/sign', {
      entryIds: entryIds.slice(0, SIGN_AT_ONCE),
    });
    if (!result.ok) setError(ipdErrorMessage(result));
    await reload();
    busy.current = false;
    setSigning(false);
  }

  const days = rowsOf(list?.days ?? []);
  const charging = days.filter((d) => !d.takeBack);

  return (
    <div className="section-stack">
      <PageHeader
        title={copy.toSignTitle}
        description={copy.toSignHint}
        actions={
          canOpenFiles ? (
            <Link href="/app/ipd/admissions" className={buttonVariants({ variant: 'outline' })}>
              <ArrowLeft aria-hidden="true" />
              {staffCopy.ipd.admissions.title}
            </Link>
          ) : null
        }
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {list && !list.doctor ? <Alert tone="info">{copy.notDoctor}</Alert> : null}
      {list?.more ? <Alert tone="info">{copy.moreUnsigned}</Alert> : null}
      {list?.doctor ? (
        <StatRow>
          <StatCard
            icon={<Users />}
            label={copy.patientsToReview}
            value={new Set(days.map((d) => d.admissionId)).size}
          />
          <StatCard
            icon={<FileSignature />}
            tone="amber"
            label={copy.unsignedEntries}
            value={days.reduce((n, d) => n + d.entries.length, 0)}
          />
        </StatRow>
      ) : null}
      {list?.doctor ? (
        <IpdCard title={copy.toSignTitle}>
          {days.length === 0 ? (
            <EmptyState compact title={copy.nothingToSign} />
          ) : (
            <DataTable<SignRow>
              ariaLabel={copy.toSignTitle}
              stackOnPhone
              rows={days}
              columns={[
                {
                  id: 'ip',
                  header: staffCopy.ipd.admissions.ipNumber,
                  nowrap: true,
                  cell: (d) => d.ipNumber,
                },
                {
                  id: 'patient',
                  header: copy.patient,
                  cell: (d) =>
                    canOpenFiles ? (
                      <Link href={`/app/ipd/admissions/${d.admissionId}`} className="ui-name-link">
                        {d.patientName}
                      </Link>
                    ) : (
                      <span>{d.patientName}</span>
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
                  id: 'status',
                  header: staffCopy.ipd.admissions.status,
                  cell: () => <Badge variant="warning">{copy.unsignedChip}</Badge>,
                },
                {
                  id: 'sign',
                  header: copy.action,
                  align: 'end',
                  cell: (d) => (
                    <Button
                      type="button"
                      size="sm"
                      disabled={signing}
                      variant={d.takeBack ? 'outline' : 'default'}
                      aria-label={`${d.takeBack ? copy.signTakeBack : copy.sign} ${d.patientName} ${dayMonth(d.date)}`}
                      onClick={() => void sign(d.entries.map((e) => e.id))}
                    >
                      {d.takeBack ? copy.signTakeBack : copy.sign}
                    </Button>
                  ),
                },
              ]}
            />
          )}
          {charging.length > 1 ? (
            <div>
              <Button
                type="button"
                variant="outline"
                disabled={signing}
                className="touch-target"
                onClick={() => void sign(charging.flatMap((d) => d.entries.map((e) => e.id)))}
              >
                {copy.signAll}
              </Button>
            </div>
          ) : null}
        </IpdCard>
      ) : null}
      {patients ? (
        <IpdCard title={staffCopy.ipd.visiting.myPatients}>
          {patients.length === 0 ? (
            <EmptyState compact title={staffCopy.ipd.visiting.noPatients} />
          ) : (
            <DataTable<VisitingPatients['items'][number] & { id: string }>
              ariaLabel={staffCopy.ipd.visiting.myPatients}
              stackOnPhone
              rows={patients.map((p) => ({ ...p, id: p.admissionId }))}
              columns={[
                {
                  id: 'ip',
                  header: staffCopy.ipd.admissions.ipNumber,
                  nowrap: true,
                  cell: (p) => p.ipNumber,
                },
                { id: 'patient', header: copy.patient, cell: (p) => p.patientName },
                {
                  id: 'bed',
                  header: copy.bed,
                  cell: (p) =>
                    p.bed ? bedName(p.bed.wardName, p.bed.bedNo, p.bed.bedsInWard) : '',
                },
                {
                  id: 'role',
                  header: staffCopy.ipd.visiting.role,
                  cell: (p) =>
                    p.consultant
                      ? staffCopy.ipd.visiting.consultant
                      : staffCopy.ipd.visiting.visitsOnly,
                },
              ]}
            />
          )}
        </IpdCard>
      ) : null}
    </div>
  );
}
