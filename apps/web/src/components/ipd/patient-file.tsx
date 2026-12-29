'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  AskCancelDialog,
  BillingTypeDialog,
  CancelAdmissionDialog,
  CorrectTimeDialog,
  EditAdmissionDialog,
} from '@/components/ipd/admission-dialogs';
import { GiveBedDialog, TransferDialog } from '@/components/ipd/bed-dialogs';
import { IpdCard, KeyValues } from '@/components/ipd/ipd-ui';
import {
  DepositDialog,
  RefundNowDialog,
  RefundRequestDialog,
} from '@/components/ipd/money-dialogs';
import { EarlierResults } from '@/components/ipd/earlier-results';
import {
  BedHistory,
  chargeLabel,
  MoneyCharges,
  summaryOf,
  useAccount,
  type BedRow,
} from '@/components/ipd/money-section';
import { OrderDialog, OrdersSection } from '@/components/ipd/orders-section';
import { RefundActions, refundChoices } from '@/components/ipd/refund-actions';
import { TallySection } from '@/components/ipd/tally-section';
import { DirectPrintButton } from '@/components/print/direct-print-button';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { PageHeader } from '@/components/ui/page-header';
import { PersonHeader } from '@/components/ui/person-header';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { TokenChip } from '@/components/ui/token-chip';
import { DetailsList, Workspace } from '@/components/ui/workspace';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { bedName } from '@/lib/ipd/beds';
import { ipdGet } from '@/lib/ipd/client';
import { ipdErrorMessage } from '@/lib/ipd/errors';
import { shownBedStart, stayDay } from '@/lib/ipd/stay';
import type { AccountView, AdmissionChange, AdmissionFile, AdmissionStatus } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';
import { errorMessageFor } from '@/lib/patients/client';
import { ageDisplay, genderLabel } from '@/lib/patients/format';
import { printPaths } from '@/lib/print/direct-print';

const STATUS_TONE: Record<AdmissionStatus, BadgeVariant> = {
  ADMITTED: 'success',
  DISCHARGE_REQUESTED: 'warning',
  DISCHARGED: 'neutral',
  CANCELLED: 'danger',
};

type Event = { id: string; at: string; what: string; by: string };

/** What happened on this admission, newest first, from what the file and the account already say. */
function activityOf(file: AdmissionFile, account: AccountView | null): Event[] {
  const copy = staffCopy.ipd.file;
  const events: Event[] = [
    {
      id: 'admitted',
      at: file.recordedAdmittedAt ?? file.admittedAt,
      what: fill(copy.eventAdmitted, { ip: file.ipNumber }),
      by: '',
    },
    ...file.history.map((h, i) => {
      const bed = bedName(h.wardName, h.bedNo, h.bedsInWard);
      return {
        id: `bed-${h.id}`,
        at: h.from,
        what:
          i === 0
            ? fill(copy.eventBed, { bed })
            : fill(copy.eventMoved, { bed, reason: h.reason ?? '' }),
        by: '',
      };
    }),
    ...file.changes.map((c) => ({
      id: c.id,
      at: c.at,
      by: c.by,
      what: c.fields.some((f) => f.field === 'admittedAt')
        ? fill(copy.eventTime, { reason: c.reason ?? '' })
        : fill(copy.eventChanged, { fields: c.fields.map((f) => fieldLabel(f.field)).join(', ') }),
    })),
  ];
  for (const r of file.cancelRequests ?? []) {
    const what = fill(copy.eventCancelAsked, { reason: r.reason });
    events.push({ id: r.id, at: r.at, by: r.by, what });
    // an approved or closed one is told by the cancel itself
    if (r.status === 'DECLINED' && r.decidedAt) {
      events.push({
        id: `${r.id}-decided`,
        at: r.decidedAt,
        by: r.decidedBy ?? '',
        what: fill(copy.eventCancelDeclined, { note: r.note ?? '' }),
      });
    }
  }
  if (file.cancelled) {
    events.push({
      id: 'cancelled',
      at: file.cancelled.at,
      by: file.cancelled.by,
      what: fill(copy.eventCancelled, { reason: file.cancelled.reason }),
    });
  }
  for (const d of account?.deposits ?? []) {
    const amount = formatPaise(d.amountPaise);
    events.push({ id: d.id, at: d.at, by: d.by, what: fill(copy.eventDeposit, { amount }) });
  }
  for (const r of account?.refundRequests ?? []) {
    const amount = formatPaise(r.amountPaise);
    // a refund by one person is one event: nothing was asked of anyone
    if (r.direct) {
      const what = fill(copy.eventRefundedAlone, { amount });
      events.push({ id: r.id, at: r.at, by: r.by, what });
      continue;
    }
    events.push({ id: r.id, at: r.at, by: r.by, what: fill(copy.eventRefundAsked, { amount }) });
    if (r.status !== 'REQUESTED' && r.decidedAt) {
      events.push({
        id: `${r.id}-decided`,
        at: r.decidedAt,
        by: r.decidedBy ?? '',
        what: fill(r.status === 'APPROVED' ? copy.eventRefunded : copy.eventRefundDeclined, {
          amount,
        }),
      });
    }
  }
  for (const d of account?.discounts ?? []) {
    const amount = formatPaise(d.amountPaise);
    events.push({ id: d.id, at: d.at, by: d.by, what: fill(copy.eventDiscount, { amount }) });
    if (d.reversed) {
      events.push({
        id: `${d.id}-back`,
        at: d.reversed.at,
        by: d.reversed.by,
        what: fill(copy.eventDiscountReversed, { amount }),
      });
    }
  }
  for (const c of account?.charges ?? []) {
    if (c.reversed && !c.reversed.bySystem) {
      events.push({
        id: `${c.id}-back`,
        at: c.reversed.at,
        by: c.reversed.by,
        what: fill(copy.eventChargeReversed, { what: chargeLabel(c) }),
      });
    }
  }
  return events.sort((a, b) => b.at.localeCompare(a.at));
}

/** The label of each detail the history names. */
function fieldLabel(field: string): string {
  const admit = staffCopy.ipd.admit;
  const file = staffCopy.ipd.file;
  const labels: Record<string, string> = {
    source: file.source,
    consultant: file.consultant,
    reason: file.reason,
    referredBy: file.referredBy,
    mlc: file.mlc,
    insured: file.insurance,
    insurerName: file.insurer,
    policyNumber: file.policy,
    attenderName: staffCopy.ipd.file.attenderFields.name,
    attenderRelation: admit.relation,
    attenderPhone: staffCopy.ipd.file.attenderFields.phone,
    attenderAddress: staffCopy.ipd.file.attenderFields.address,
    admittedAt: file.admitted,
  };
  return labels[field] ?? field;
}

function changeLine(change: AdmissionChange['fields'][number]): string {
  const copy = staffCopy.ipd.file;
  const shown = (value: string | boolean | null) => {
    if (value === null || value === '') return copy.blank;
    if (typeof value === 'boolean') return value ? copy.yes : copy.no;
    if (change.field === 'insured') {
      return value ? staffCopy.ipd.admit.insurance : staffCopy.ipd.admit.selfPay;
    }
    if (change.field === 'source') return staffCopy.ipd.sources[value] ?? value;
    if (change.field === 'admittedAt') return formatDateAndTime(value);
    return value;
  };
  return fill(copy.change, {
    field: fieldLabel(change.field),
    old: shown(change.old),
    new: shown(change.new),
  });
}

/** The patient file: header, the Overview and Charges tabs, and what may be done. */
export function PatientFile({
  admissionId,
  initial,
  initialErrorCode,
  canAllot,
  canEdit,
  canBilling = false,
  canAdmin,
  canDeposit = false,
  canAskRefund = false,
  canOrder = false,
  canSheets = false,
  canViewProfile = false,
  initialTab = 'overview',
  money = null,
  tally = null,
}: {
  admissionId: string;
  initial: AdmissionFile | null;
  initialErrorCode: string | null;
  canAllot: boolean;
  /** ipd.admissions.create */
  canEdit: boolean;
  /** ipd.insurance.manage */
  canBilling?: boolean;
  /** ipd.setup.write (Admin and Super Admin): correct the time, cancel. */
  canAdmin: boolean;
  /** ipd.deposits.collect: taking a deposit does not need the right to see the charges. */
  canDeposit?: boolean;
  /** ipd.refunds.request */
  canAskRefund?: boolean;
  /** ipd.orders.raise */
  canOrder?: boolean;
  /** ipd.sheets.read: the results from before this admission. */
  canSheets?: boolean;
  /** patients.registry.read: the patient's own record. */
  canViewProfile?: boolean;
  /** The tab a link may open the file on. */
  initialTab?: string;
  /** Present with ipd.tally.write, ipd.tally.sign or ipd.charges.read. */
  tally?: { canWrite: boolean; canSign: boolean } | null;
  /** Present with ipd.charges.read. */
  money?: {
    initial: AccountView | null;
    errorCode: string | null;
    canWrite: boolean;
    canApprove: boolean;
  } | null;
}) {
  const copy = staffCopy.ipd.file;
  const [file, setFile] = useState(initial);
  const [error, setError] = useState(initialErrorCode ? errorMessageFor(initialErrorCode) : null);
  const [dialog, setDialog] = useState<
    | 'give'
    | 'transfer'
    | 'edit'
    | 'billing'
    | 'time'
    | 'cancel'
    | 'askCancel'
    | 'deposit'
    | 'refund'
    | 'refundNow'
    | 'order'
    | null
  >(null);
  const [tab, setTab] = useState(initialTab);
  // goes up when an order was made from the Actions card, so the Orders tab reads again
  const [ordered, setOrdered] = useState(0);
  const accountState = useAccount({
    admissionId,
    initial: money?.initial ?? null,
    initialErrorCode: money?.errorCode ?? null,
    // without the right there is no account to read again
    changed: money ? file : null,
  });

  async function reload() {
    setDialog(null);
    const result = await ipdGet<AdmissionFile>(`admissions/${admissionId}`);
    if (result.ok) {
      setFile(result.data);
      setError(null);
    } else {
      setError(ipdErrorMessage(result));
    }
  }

  if (!file) {
    return (
      <div className="section-stack">
        <PageHeader title={copy.title} />
        <Alert tone="danger">{error ?? copy.loadError}</Alert>
      </div>
    );
  }

  const open = file.status !== 'DISCHARGED' && file.status !== 'CANCELLED';
  const canCollect = canDeposit && open;
  // the latest request to cancel: waiting, or the answer to who asked
  const cancelRequest = open ? file.cancelRequests?.[0] : undefined;
  const cancelWaiting = cancelRequest?.status === 'REQUESTED';
  // who may admit but not cancel asks; who may cancel does it in one step
  const canAskCancel = open && canEdit && !canAdmin && !cancelWaiting;
  // what can still go back comes from the account, so it needs the right to see the charges
  const account = money ? accountState.account : null;
  const refundable = account?.refundablePaise ?? 0;
  const refunds = refundChoices(account, canAskRefund);
  const showRefunds = refunds.now || refunds.ask || refunds.waiting > 0 || refunds.limited !== null;
  const totals = account ? summaryOf(account) : null;
  const age = file.patient.ageYears === null ? '' : ageDisplay({ ageYears: file.patient.ageYears });
  const bedNow = file.bed
    ? bedName(file.bed.wardName, file.bed.bedNo, file.bed.bedsInWard)
    : open
      ? copy.noBed
      : '';
  const day = open ? stayDay(file.admittedAt) : null;
  // for the bed history, the room history and the tally's bed lines; the activity list keeps the records
  const beds: BedRow[] = file.history.map((h, i) => ({
    id: h.id,
    bed: bedName(h.wardName, h.bedNo, h.bedsInWard),
    category: h.categoryName,
    from: shownBedStart(file, h.from, i),
    to: h.to,
  }));
  const attender = [
    [file.attender.name, file.attender.relation].filter(Boolean).join(', '),
    file.attender.phone,
  ]
    .filter(Boolean)
    .join(' · ');
  const billing = file.insured
    ? [staffCopy.ipd.admit.insurance, file.insurerName, file.policyNumber]
        .filter(Boolean)
        .join(' · ')
    : staffCopy.ipd.admit.selfPay;
  const tabs = [
    { value: 'overview', label: copy.tabOverview },
    { value: 'orders', label: copy.tabOrders },
    ...(canSheets ? [{ value: 'earlier', label: copy.tabEarlier }] : []),
    ...(money ? [{ value: 'charges', label: copy.tabCharges }] : []),
    ...(tally ? [{ value: 'tally', label: staffCopy.ipd.tally.tab }] : []),
  ];

  const sex = genderLabel(file.patient.gender);
  const who = [age, sex].filter(Boolean).join(' / ');
  // the slip speaks of charges: it is for those who may see amounts
  const canPrintSlip = !file.cancelled && Boolean(money);
  const actionable =
    open && (canOrder || canAllot || canEdit || canBilling || canAdmin || canCollect);
  const overview = (
    [
      [staffCopy.ipd.admit.ipNumber, file.ipNumber],
      [copy.bed, [file.bed?.categoryName, bedNow].filter(Boolean).join(', ')],
      [copy.consultant, file.consultantName],
      [copy.dayOfStay, day],
      [copy.billing, billing],
      [
        staffCopy.ipd.money.depositHeld,
        account && account.depositPaise > 0 ? formatPaise(account.depositHeldPaise) : null,
      ],
      [copy.pendingOrders, file.pendingOrders || null],
      [copy.admitted, formatDateAndTime(file.admittedAt)],
      [copy.source, staffCopy.ipd.sources[file.source]],
      [copy.reason, file.reason],
      [copy.referredBy, file.referredBy],
      [copy.mlcCase, file.mlc ? copy.yes : copy.no],
      [copy.attender, attender],
      [staffCopy.ipd.admit.address, file.attender.address],
      [
        copy.recordedLabel,
        file.recordedAdmittedAt ? formatDateAndTime(file.recordedAdmittedAt) : null,
      ],
      [copy.discharge, !file.cancelled && open ? copy.notYet : null],
    ] as [string, ReactNode][]
  )
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([label, value]) => ({ label, value }));

  return (
    <div className="section-stack">
      <PageHeader
        title={copy.title}
        description={[file.ipNumber, file.bed?.wardName].filter(Boolean).join(' · ')}
        actions={
          <Link href="/app/ipd/admissions" className={buttonVariants({ variant: 'outline' })}>
            <ArrowLeft aria-hidden="true" />
            {copy.back}
          </Link>
        }
      />
      <PersonHeader
        id={file.patient.id}
        name={file.patient.name}
        nameAs="h2"
        line={[file.patient.uhid, who].filter(Boolean).join(' · ')}
        phone={file.patient.phone ?? undefined}
        facts={[
          { label: copy.factIp, value: <TokenChip>{file.ipNumber}</TokenChip> },
          { label: copy.consultant, value: file.consultantName },
          { label: copy.bed, value: bedNow || staffCopy.ipd.statuses[file.status] },
          {
            label: copy.status,
            value: (
              <span className="ipd-head-badges">
                <Badge variant={STATUS_TONE[file.status]}>
                  {staffCopy.ipd.statuses[file.status]}
                </Badge>
                <Badge variant="info">
                  {file.insured ? staffCopy.ipd.admit.insurance : staffCopy.ipd.admit.selfPay}
                </Badge>
                {account?.billAlert ? (
                  <Badge variant="warning">{staffCopy.ipd.money.billAlert}</Badge>
                ) : null}
                {file.mlc ? <Badge variant="warning">{copy.mlc}</Badge> : null}
              </span>
            ),
          },
        ]}
        actions={
          canViewProfile ? (
            <Link
              href={`/app/patients/${file.patient.id}`}
              className={buttonVariants({ variant: 'outline' })}
            >
              {copy.viewProfile}
            </Link>
          ) : undefined
        }
      />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {file.cancelled ? (
        <Alert tone="warning">
          {fill(copy.cancelledBy, {
            name: file.cancelled.by,
            time: formatDateAndTime(file.cancelled.at),
            reason: file.cancelled.reason,
          })}
        </Alert>
      ) : null}
      {open && file.consultantCannotSign ? (
        <Alert tone="warning">{staffCopy.ipd.visiting.cannotSignChosen}</Alert>
      ) : null}
      {cancelRequest && cancelWaiting ? (
        <Alert tone="warning">
          {fill(copy.cancelWaiting, {
            name: cancelRequest.by,
            time: formatDateAndTime(cancelRequest.at),
            reason: cancelRequest.reason,
          })}
        </Alert>
      ) : null}
      {cancelRequest?.status === 'DECLINED' && cancelRequest.decidedAt ? (
        <Alert tone="info">
          {fill(copy.cancelDeclined, {
            name: cancelRequest.decidedBy ?? '',
            time: formatDateAndTime(cancelRequest.decidedAt),
            note: cancelRequest.note ?? '',
          })}
        </Alert>
      ) : null}

      {tabs.length > 1 ? (
        <Tabs idBase="ipd-file" items={tabs} value={tab} onChange={setTab} />
      ) : null}

      <TabPanel when="overview" value={tab} idBase="ipd-file">
        <div className="section-stack">
          {money && accountState.error ? <Alert tone="danger">{accountState.error}</Alert> : null}
          <Workspace layout="details">
            <div className="ipd-side">
              <IpdCard title={copy.overview}>
                <div className="ipd-details">
                  <DetailsList rows={overview} />
                </div>
              </IpdCard>
              <IpdCard title={copy.activity}>
                <DataTable
                  ariaLabel={copy.activity}
                  stackOnPhone
                  rows={activityOf(file, account)}
                  columns={[
                    {
                      id: 'at',
                      header: copy.when,
                      nowrap: true,
                      cell: (e) => formatDateAndTime(e.at),
                    },
                    { id: 'what', header: copy.what, cell: (e) => e.what },
                    { id: 'by', header: copy.byWhom, cell: (e) => e.by },
                  ]}
                />
              </IpdCard>
              {file.changes.length > 0 ? (
                <IpdCard title={copy.changes}>
                  <DataTable
                    ariaLabel={copy.changes}
                    stackOnPhone
                    rows={file.changes}
                    columns={[
                      { id: 'at', header: copy.changedAt, cell: (c) => formatDateAndTime(c.at) },
                      { id: 'by', header: copy.changedBy, cell: (c) => c.by },
                      {
                        id: 'what',
                        header: copy.changed,
                        cell: (c) => (
                          <ul>
                            {c.fields.map((f) => (
                              <li key={f.field}>{changeLine(f)}</li>
                            ))}
                          </ul>
                        ),
                      },
                      { id: 'why', header: copy.why, cell: (c) => c.reason ?? '' },
                    ]}
                  />
                </IpdCard>
              ) : null}
            </div>
            <div className="ipd-side">
              {showRefunds || actionable || canPrintSlip ? (
                <IpdCard title={copy.actions}>
                  <div className="ipd-actions">
                    {open && canOrder ? (
                      <Button type="button" variant="outline" onClick={() => setDialog('order')}>
                        {copy.order}
                      </Button>
                    ) : null}
                    {open && canAllot && !file.bed ? (
                      <Button type="button" onClick={() => setDialog('give')}>
                        {staffCopy.ipd.waiting.give}
                      </Button>
                    ) : null}
                    {open && canAllot && file.bed ? (
                      <Button type="button" variant="outline" onClick={() => setDialog('transfer')}>
                        {copy.transfer}
                      </Button>
                    ) : null}
                    {canCollect ? (
                      <Button type="button" variant="outline" onClick={() => setDialog('deposit')}>
                        {copy.addDeposit}
                      </Button>
                    ) : null}
                    {open && canBilling ? (
                      <Button type="button" variant="outline" onClick={() => setDialog('billing')}>
                        {staffCopy.ipd.billingChange.action}
                      </Button>
                    ) : null}
                    {open && canEdit ? (
                      <Button type="button" variant="outline" onClick={() => setDialog('edit')}>
                        {copy.edit}
                      </Button>
                    ) : null}
                    {canPrintSlip ? (
                      <DirectPrintButton
                        path={printPaths.admissionSlip(file.id)}
                        label={copy.printSlip}
                        variant="outline"
                        size="default"
                      />
                    ) : null}
                    <RefundActions
                      account={account}
                      canAskRefund={canAskRefund}
                      onNow={() => setDialog('refundNow')}
                      onAsk={() => setDialog('refund')}
                    />
                    {open && canAdmin ? (
                      <Button type="button" variant="outline" onClick={() => setDialog('time')}>
                        {copy.correctTime}
                      </Button>
                    ) : null}
                    {open && canAdmin ? (
                      <Button type="button" variant="outline" onClick={() => setDialog('cancel')}>
                        {copy.cancel}
                      </Button>
                    ) : null}
                    {canAskCancel ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setDialog('askCancel')}
                      >
                        {copy.askCancel}
                      </Button>
                    ) : null}
                  </div>
                </IpdCard>
              ) : null}
              {totals && account ? (
                <IpdCard title={copy.moneySoFar}>
                  <KeyValues
                    rows={[
                      [copy.billedDays, totals.days],
                      [staffCopy.ipd.money.roomFees, formatPaise(totals.roomFees)],
                      [staffCopy.ipd.money.other, formatPaise(totals.other)],
                      [copy.chargesSoFar, formatPaise(account.chargesPaise)],
                      [staffCopy.ipd.money.discounts, formatPaise(account.discountPaise)],
                      [copy.balance, formatPaise(account.balancePaise)],
                    ]}
                  />
                  <p className="type-small text-muted-foreground">
                    {copy.billedDaysHint}
                    {account.billAlertPaise > 0
                      ? ` ${fill(staffCopy.ipd.money.alertAt, {
                          amount: formatPaise(account.billAlertPaise),
                        })}`
                      : ''}
                  </p>
                </IpdCard>
              ) : null}
              <BedHistory title={copy.history} rows={beds} />
            </div>
          </Workspace>
        </div>
      </TabPanel>

      {/* read when it is opened, so it never slows the file down */}
      {tab === 'orders' ? (
        <TabPanel when="orders" value={tab} idBase="ipd-file">
          <OrdersSection
            admissionId={file.id}
            version={ordered}
            onOrder={() => setDialog('order')}
            onChanged={() => void reload()}
          />
        </TabPanel>
      ) : null}

      {canSheets && tab === 'earlier' ? (
        <TabPanel when="earlier" value={tab} idBase="ipd-file">
          <EarlierResults admissionId={file.id} />
        </TabPanel>
      ) : null}

      {money ? (
        <TabPanel when="charges" value={tab} idBase="ipd-file">
          <MoneyCharges
            admissionId={admissionId}
            state={accountState}
            canWrite={money.canWrite}
            canApprove={money.canApprove}
            canCollect={canDeposit}
            canRefund={canAskRefund}
            beds={beds}
          />
        </TabPanel>
      ) : null}

      {dialog === 'refund' ? (
        <RefundRequestDialog
          admissionId={file.id}
          refundablePaise={refundable}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'refundNow' && account?.refundAlone ? (
        <RefundNowDialog
          admissionId={file.id}
          maxPaise={account.refundAlone.maxPaise}
          waitingPaise={account.refundAlone.waitingPaise}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'order' ? (
        <OrderDialog
          admissionId={file.id}
          onClose={() => setDialog(null)}
          onDone={() => {
            setOrdered((n) => n + 1);
            void reload();
          }}
        />
      ) : null}
      {dialog === 'deposit' ? (
        <DepositDialog
          admissionId={file.id}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {/* read when it is opened, so it never slows the file down */}
      {tally && tab === 'tally' ? (
        <TabPanel when="tally" value={tab} idBase="ipd-file">
          <TallySection
            admissionId={file.id}
            canWrite={tally.canWrite}
            canSign={tally.canSign}
            moves={beds.map((b) => ({ from: b.from, bed: b.bed }))}
            defaultDoctorId={file.consultantId}
            onChanged={() => void reload()}
          />
        </TabPanel>
      ) : null}

      {dialog === 'billing' ? (
        <BillingTypeDialog
          file={file}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'edit' ? (
        <EditAdmissionDialog
          file={file}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'time' ? (
        <CorrectTimeDialog
          file={file}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'cancel' ? (
        <CancelAdmissionDialog
          file={file}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'askCancel' ? (
        <AskCancelDialog file={file} onClose={() => setDialog(null)} onDone={() => void reload()} />
      ) : null}
      {dialog === 'give' ? (
        <GiveBedDialog
          admissionId={file.id}
          patientName={file.patient.name}
          gender={file.patient.gender}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
      {dialog === 'transfer' && file.bed ? (
        <TransferDialog
          fromBedId={file.bed.bedId}
          ipNumber={file.ipNumber}
          fromBed={`${file.bed.categoryName}, ${bedName(file.bed.wardName, file.bed.bedNo, file.bed.bedsInWard)}`}
          fromCategory={file.bed.categoryName}
          since={file.history.find((h) => h.to === null)?.from ?? null}
          admissionId={file.id}
          patientName={file.patient.name}
          gender={file.patient.gender}
          onClose={() => setDialog(null)}
          onDone={() => void reload()}
        />
      ) : null}
    </div>
  );
}
