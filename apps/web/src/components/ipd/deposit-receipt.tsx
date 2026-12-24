import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import type { DepositReceipt } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

/** The printed deposit receipt: the receipt number, whose admission, how much, how and to whom. */
export function DepositReceiptSheet({
  receipt,
  hospitalName,
  branchName,
  address,
  contact,
}: {
  receipt: DepositReceipt;
  hospitalName: string;
  branchName: string;
  address: string;
  contact: string;
}) {
  const copy = staffCopy.ipd.receipt;
  const references = receipt.modes.map((m) => m.referenceNo).filter(Boolean);
  const rows: [string, string][] = [
    [copy.number, receipt.receiptNumber],
    [copy.date, formatDateAndTime(receipt.at)],
    [copy.attender, [receipt.attenderName, receipt.attenderRelation].filter(Boolean).join(', ')],
    [copy.patient, fill(copy.patientIp, { name: receipt.patientName, ip: receipt.ipNumber })],
    [copy.uhid, receipt.uhid],
    [copy.amount, formatPaise(receipt.amountPaise)],
    [copy.mode, receipt.modes.map((m) => m.name).join(', ')],
    [copy.reference, references.join(', ')],
    [copy.receivedBy, receipt.receivedBy],
  ];
  return (
    <article className="section-stack">
      <header className="ipd-slip-head">
        <h1 className="type-title">{hospitalName}</h1>
        <p className="type-small">{[branchName, address, contact].filter(Boolean).join(' · ')}</p>
      </header>
      <h2 className="type-label-strong ipd-slip-title">{copy.title}</h2>
      <table className="ipd-slip">
        <tbody>
          {rows
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{value}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <p className="type-small">{copy.note}</p>
      <div className="ipd-slip-sign type-small">
        <span>{copy.relative}</span>
        <span>{copy.receptionist}</span>
      </div>
    </article>
  );
}
