import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDate } from '@/lib/format-datetime';
import type { RadiologyPrintData } from '@/lib/radiology/types';

const copy = staffCopy.radiology.receipt;

/**
 * The receipt of one scan bill, as a bare printable document for the hidden print frame (server component). The hospital
 * name comes from the session; money is whole paise; a second print says DUPLICATE. No page chrome, no links.
 */
export function RadiologyReceipt({
  data,
  hospitalName,
}: {
  data: RadiologyPrintData;
  hospitalName: string;
}) {
  const { bill, patient } = data;
  const payments = bill.payments ?? [];
  const lines = bill.lines ?? [];
  const receiptNumbers = [...new Set(payments.map((p) => p.receiptNumber))];
  const rows: Array<[string, string]> = [
    [copy.bill, bill.billNumber],
    ...(receiptNumbers.length
      ? ([[copy.receipt, receiptNumbers.join(', ')]] as Array<[string, string]>)
      : []),
    [copy.date, formatDate(bill.billDate)],
    [copy.patient, patient.name],
    [copy.uhid, patient.uhid],
    [copy.doctor, data.doctorName],
  ];
  return (
    <section className="visit-receipt" aria-label={copy.title}>
      <p className="visit-receipt-hospital type-heading font-semibold">{hospitalName}</p>
      <p className="type-label text-muted-foreground">
        {copy.title}
        {data.duplicate ? ` · ${copy.duplicate}` : ''}
      </p>
      <dl className="patient-slip-details">
        {rows.map(([label, value]) => (
          <div key={label} className="patient-slip-row">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <table className="visit-receipt-lines">
        <thead>
          <tr>
            <th scope="col">{copy.scan}</th>
            <th scope="col" className="visit-receipt-amount">
              {copy.amount}
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.lineNo}>
              <td>{line.description}</td>
              <td className="visit-receipt-amount">{formatPaise(line.lineTotalPaise)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{copy.total}</th>
            <td className="visit-receipt-amount font-semibold">{formatPaise(bill.totalPaise)}</td>
          </tr>
        </tfoot>
      </table>
      {payments.length ? (
        <dl className="patient-slip-details">
          {payments.map((p) => (
            <div key={p.id} className="patient-slip-row">
              <dt className="text-muted-foreground">
                {copy.paidBy}: {p.paymentMode.name}
                {p.referenceNo ? ` · ${p.referenceNo}` : ''}
              </dt>
              <dd className="font-medium">{formatPaise(p.amountPaise)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <p className="type-small text-muted-foreground">
        {bill.billedBy ? `${copy.billedBy}: ${bill.billedBy}` : ''}
      </p>
      <p className="type-small text-muted-foreground">{copy.footnote}</p>
    </section>
  );
}
