import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { formatDate, formatDateAndTime } from '@/lib/format-datetime';
import type { AccountView, AdmissionFile } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

/** One deposit or refund of the statement. A refund has no number of its own in the account. */
type Entry = { id: string; at: string; lines: string[]; received?: number; refunded?: number };

/** Every deposit and refund, oldest first. */
function entriesOf(account: AccountView): Entry[] {
  const money = staffCopy.ipd.money;
  return [
    ...account.deposits.map((d) => ({
      id: d.id,
      at: d.at,
      lines: [
        fill(money.depositIn, { mode: d.mode }),
        [fill(money.receiptLine, { number: d.receiptNumber }), d.referenceNo]
          .filter(Boolean)
          .join(' · '),
        fill(money.logReceivedBy, { name: d.by }),
      ],
      received: d.amountPaise,
    })),
    ...account.refunds.map((r) => ({
      id: r.id,
      at: r.at,
      lines: [fill(money.refundIn, { mode: r.mode }), fill(money.logRefundedBy, { name: r.by })],
      refunded: r.amountPaise,
    })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** The printed deposit and refund statement of one admission. The totals are the server's own. */
export function MoneyStatementSheet({
  file,
  account,
  hospitalName,
  branchName,
  address,
  contact,
}: {
  file: AdmissionFile;
  account: AccountView;
  hospitalName: string;
  branchName: string;
  address: string;
  contact: string;
}) {
  const copy = staffCopy.ipd.statement;
  const receipt = staffCopy.ipd.receipt;
  const entries = entriesOf(account);
  const vouchers = account.refundRequests
    .filter((r) => r.status === 'APPROVED' && r.refundNumber)
    .sort((a, b) => Date.parse(a.decidedAt ?? a.at) - Date.parse(b.decidedAt ?? b.at));
  const facts: [string, string][] = [
    [receipt.patient, fill(receipt.patientIp, { name: file.patient.name, ip: file.ipNumber })],
    [receipt.uhid, file.patient.uhid],
    [copy.admitted, formatDateAndTime(file.admittedAt)],
    [copy.asOf, formatDate(account.today)],
  ];
  const totals: [string, number][] = [
    [copy.totalReceived, account.depositPaise],
    [copy.totalRefunded, account.refundedPaise],
    [copy.held, account.depositHeldPaise],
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
          {facts.map(([label, value]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {entries.length === 0 ? (
        <p className="type-small">{copy.none}</p>
      ) : (
        <table className="ipd-slip type-small" aria-label={copy.title}>
          <thead>
            <tr>
              <th scope="col">{copy.date}</th>
              <th scope="col">{copy.details}</th>
              <th scope="col" className="text-end">
                {copy.received}
              </th>
              <th scope="col" className="text-end">
                {copy.refunded}
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td>{formatDateAndTime(e.at)}</td>
                <td>
                  {e.lines.map((line) => (
                    <div key={line}>{line}</div>
                  ))}
                </td>
                <td className="text-end">
                  {e.received === undefined ? '' : formatPaise(e.received)}
                </td>
                <td className="text-end">
                  {e.refunded === undefined ? '' : formatPaise(e.refunded)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <table className="ipd-slip">
        <tbody>
          {totals.map(([label, paise]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td className="text-end">{formatPaise(paise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {vouchers.length > 0 ? (
        <section className="stack-tight">
          <h3 className="type-label-strong">{copy.vouchers}</h3>
          <table className="ipd-slip type-small" aria-label={copy.vouchers}>
            <tbody>
              {vouchers.map((r) => (
                <tr key={r.id}>
                  <td>{formatDateAndTime(r.decidedAt ?? r.at)}</td>
                  <td>{fill(staffCopy.ipd.money.voucher, { number: r.refundNumber! })}</td>
                  <td className="text-end">{formatPaise(r.amountPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      <div className="ipd-slip-sign type-small">
        <span>{receipt.relative}</span>
        <span>{receipt.receptionist}</span>
      </div>
    </article>
  );
}
