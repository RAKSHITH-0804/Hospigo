'use client';

import Link from 'next/link';
import { PagedList } from '@/components/billing/paged-list';
import { DirectPrintButton } from '@/components/print/direct-print-button';
import type { DataTableColumn } from '@/components/ui/data-table';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import type { ConsultationBillRow, DepositReceiptRow, Page } from '@/lib/billing/types';
import { formatDateAndTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import { printPaths } from '@/lib/print/direct-print';

const copy = staffCopy.billingArea.bills;

const when = (createdAt: string) => (
  <span className="type-label billing-nowrap">{formatDateAndTime(createdAt)}</span>
);

const patient = (p: { name: string; uhid: string }) => (
  <div className="billing-nowrap flex flex-col">
    <span className="type-label-strong">{p.name}</span>
    <span className="type-small text-muted-foreground">{p.uhid}</span>
  </div>
);

const money = (paid: number, refunded: number) => (
  <div className="flex flex-col">
    <span className="type-label-strong">{formatPaise(paid)}</span>
    {refunded > 0 ? (
      <span className="type-small text-muted-foreground">
        {fill(copy.refunded, { amount: formatPaise(refunded) })}
      </span>
    ) : null}
  </div>
);

export function ConsultationBillList({
  initial,
  canPrint,
}: {
  initial: Page<ConsultationBillRow> | null;
  /** opd.visits.read: the permission of the receipt's print page. */
  canPrint: boolean;
}) {
  const columns: DataTableColumn<ConsultationBillRow>[] = [
    { id: 'date', header: copy.columns.date, cell: (r) => when(r.createdAt) },
    {
      id: 'bill',
      header: copy.columns.bill,
      cell: (r) => {
        const receipts = r.receiptNumbers.join(', ');
        return (
          <div className="flex flex-col">
            <span>{r.billNumber}</span>
            {receipts && receipts !== r.billNumber ? (
              <span className="type-small text-muted-foreground">
                {copy.columns.receipt} {receipts}
              </span>
            ) : null}
          </div>
        );
      },
    },
    { id: 'patient', header: copy.columns.patient, cell: (r) => patient(r.patient) },
    {
      id: 'doctor',
      header: copy.columns.doctor,
      cell: (r) => r.doctorName ?? '',
      hideOnPhone: true,
    },
    {
      id: 'amount',
      header: copy.columns.amount,
      labelOnPhone: true,
      align: 'end',
      cell: (r) => money(r.paidPaise, r.refundedPaise),
    },
    ...(canPrint
      ? [
          {
            id: 'actions',
            header: copy.columns.actions,
            cell: (r: ConsultationBillRow) => (
              <DirectPrintButton path={printPaths.feeReceipt(r.visitId)} label={copy.print} />
            ),
          },
        ]
      : []),
  ];
  return (
    <PagedList
      endpoint="/api/staff/opd/consultation-bills"
      initial={initial}
      words={copy.consultation}
      columns={columns}
    />
  );
}

export function DepositReceiptList({
  initial,
  canPrint,
}: {
  initial: Page<DepositReceiptRow> | null;
  /** ipd.deposits.collect: the permission of the receipt's print page. */
  canPrint: boolean;
}) {
  const columns: DataTableColumn<DepositReceiptRow>[] = [
    { id: 'date', header: copy.columns.date, cell: (r) => when(r.createdAt) },
    { id: 'receipt', header: copy.columns.receipt, cell: (r) => r.receiptNumber },
    {
      id: 'admission',
      header: copy.columns.admission,
      cell: (r) => (
        <Link href={`/app/ipd/admissions/${r.admissionId}`} className="underline">
          {r.ipNumber}
        </Link>
      ),
    },
    { id: 'patient', header: copy.columns.patient, cell: (r) => patient(r.patient) },
    {
      id: 'mode',
      header: copy.columns.mode,
      cell: (r) => r.modes.join(', '),
      hideOnPhone: true,
    },
    {
      id: 'amount',
      header: copy.columns.amount,
      labelOnPhone: true,
      align: 'end',
      cell: (r) => money(r.amountPaise, r.refundedPaise),
    },
    ...(canPrint
      ? [
          {
            id: 'actions',
            header: copy.columns.actions,
            cell: (r: DepositReceiptRow) => (
              <DirectPrintButton path={printPaths.depositReceipt(r.id)} label={copy.print} />
            ),
          },
        ]
      : []),
  ];
  return (
    <PagedList
      endpoint="/api/staff/ipd/deposit-receipts"
      initial={initial}
      words={copy.deposits}
      columns={columns}
    />
  );
}
