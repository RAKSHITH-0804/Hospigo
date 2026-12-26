import { HospitalPrintHeader } from '@/components/print/hospital-print-header';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { gstText, unitText } from '@/lib/pharmacy/billing-format';
import type { PrintData } from '@/lib/pharmacy/bills-types';

const copy = staffCopy.pharmacy.billing.bills.print;
/** 27248 -> "272.48" (the rupee sign is left out of the Paid by line, as on the plain text bill) */
const rupeesText = (paise: number) => (paise / 100).toFixed(2);

/**
 * The printed bill. A4 and A5 are a table; the plain text layout is the text the API made, shown as it is in a
 * monospace block as wide as the characters-per-line setting (so dot-matrix paper prints the same columns). The header
 * is the business profile (never the hospital name); a second print says DUPLICATE (the API decides).
 */
export function BillSheet({
  data,
  logoId,
  hospitalName,
  branchName,
}: {
  data: PrintData;
  logoId?: string | null;
  hospitalName?: string | null;
  branchName?: string | null;
}) {
  const h = data.header;
  const hasDiscount = data.discountPaise > 0;
  if (data.layout === 'TEXT' && data.text !== null) {
    return (
      <pre
        className="pb-bill-text"
        data-testid="pb-bill-text"
        style={{ ['--pb-chars' as string]: data.charsPerLine }}
      >
        {data.text}
      </pre>
    );
  }
  return (
    <article className="pb-bill" data-layout={data.layout} data-testid="pb-bill-sheet">
      {data.duplicate ? (
        <p className="pb-bill-stamp" data-testid="pb-bill-duplicate">
          {copy.duplicate}
        </p>
      ) : null}
      <HospitalPrintHeader
        header={h}
        logoId={logoId}
        hospitalName={hospitalName}
        branchName={branchName}
      />
      <dl className="pb-bill-meta">
        <div>
          <dt>{copy.bill}</dt>
          <dd data-testid="pb-bill-number">{data.saleNumber}</dd>
        </div>
        <div>
          <dt>{copy.date}</dt>
          <dd>
            {data.dateText} {data.timeText}
          </dd>
        </div>
        {data.customerName ? (
          <div>
            <dt>{copy.patient}</dt>
            <dd>{data.customerName}</dd>
          </div>
        ) : null}
        {data.patientUhid ? (
          <div>
            <dt>{copy.uhid}</dt>
            <dd>{data.patientUhid}</dd>
          </div>
        ) : null}
        {data.doctorName ? (
          <div>
            <dt>{copy.doctor}</dt>
            <dd>{data.doctorName}</dd>
          </div>
        ) : null}
      </dl>
      {data.departmentName ? (
        <p className="pb-bill-department" data-testid="pb-bill-department">
          {copy.paidByPatientToDepartment.replace('{name}', data.departmentName)}
        </p>
      ) : null}
      <table className="pb-bill-table">
        <thead>
          <tr>
            <th scope="col">{copy.columns.qty}</th>
            <th scope="col">{copy.columns.particulars}</th>
            <th scope="col">{copy.columns.batch}</th>
            <th scope="col">{copy.columns.exp}</th>
            <th scope="col" className="pb-num">
              {copy.columns.rate}
            </th>
            <th scope="col" className="pb-num">
              {copy.columns.gst}
            </th>
            <th scope="col" className="pb-num">
              {copy.columns.amount}
            </th>
          </tr>
        </thead>
        <tbody>
          {data.lines.map((l, i) => (
            <tr key={i}>
              <td data-label={copy.columns.qty}>{unitText(l.unit, l.quantity)}</td>
              <td data-label={copy.columns.particulars} data-name>
                {l.medicineName}
                {l.manufacturer ? <span className="pb-bill-small"> {l.manufacturer}</span> : null}
              </td>
              <td data-label={copy.columns.batch}>{l.batchNumber}</td>
              <td data-label={copy.columns.exp}>{l.expiryText}</td>
              <td className="pb-num" data-label={copy.columns.rate}>
                {formatPaise(l.ratePaise)}
              </td>
              <td className="pb-num" data-label={copy.columns.gst}>
                {l.gstRateBp === null ? '' : gstText(l.gstRateBp)}
              </td>
              <td className="pb-num" data-label={copy.columns.amount}>
                {formatPaise(l.lineTotalPaise)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="pb-bill-totals">
        <div>
          <dt>{copy.taxable}</dt>
          <dd>{formatPaise(data.taxablePaise)}</dd>
        </div>
        <div>
          <dt>{copy.gst}</dt>
          <dd>{formatPaise(data.gstPaise)}</dd>
        </div>
        {hasDiscount ? (
          <div>
            <dt>{copy.discount}</dt>
            <dd>{formatPaise(data.discountPaise)}</dd>
          </div>
        ) : null}
        {data.roundOffPaise !== 0 ? (
          <div>
            <dt>{copy.roundOff}</dt>
            <dd>{formatPaise(data.roundOffPaise)}</dd>
          </div>
        ) : null}
        <div className="pb-bill-grand">
          <dt>{copy.total}</dt>
          <dd data-testid="pb-bill-grand">{formatPaise(data.totalPaise)}</dd>
        </div>
      </dl>
      {data.payments.length > 0 ? (
        <ul className="pb-bill-paid" data-testid="pb-bill-paid">
          {data.payments.map((p, i) => (
            <li key={i}>
              {copy.paidBy}: {p.modeName} {rupeesText(p.amountPaise)}
              {p.referenceNo ? ` (${copy.ref} ${p.referenceNo})` : ''}
            </li>
          ))}
          {data.balanceDuePaise > 0 ? (
            <li className="pb-bill-balance" data-testid="pb-bill-balance">
              {copy.balanceOnCredit} {rupeesText(data.balanceDuePaise)}
            </li>
          ) : null}
        </ul>
      ) : null}
      {data.footerText ? <p className="pb-bill-footer">{data.footerText}</p> : null}
      <p className="pb-bill-footer pb-bill-thanks">{copy.thanks}</p>
      {data.billedByName ? (
        <p className="pb-bill-small">{copy.billedBy.replace('{name}', data.billedByName)}</p>
      ) : null}
    </article>
  );
}
