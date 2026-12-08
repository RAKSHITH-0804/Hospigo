import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import { gstText, unitText } from '@/lib/pharmacy/billing-format';
import type { PrintData } from '@/lib/pharmacy/bills-types';

const copy = staffCopy.pharmacy.billing.bills.print;

/**
 * The printed bill. A4 and A5 are a table; the plain text layout is the text the API made, shown as it is in a
 * monospace block as wide as the characters-per-line setting (so dot-matrix paper prints the same columns). The header
 * is the business profile (never the hospital name); a second print says DUPLICATE (the API decides).
 */
export function BillSheet({ data }: { data: PrintData }) {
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
      <header className="pb-bill-head">
        <h1 className="pb-bill-name">{h.legalName}</h1>
        {h.addressLines.map((a) => (
          <p key={a}>{a}</p>
        ))}
        {h.phone ? (
          <p>
            {copy.phone}: {h.phone}
          </p>
        ) : null}
        {h.licences.length !== 0 ? <p>{h.licences.join(', ')}</p> : null}
        {h.gstin ? (
          <p>
            {copy.gstin}: {h.gstin}
          </p>
        ) : null}
      </header>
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
              <td>{unitText(l.unit, l.quantity)}</td>
              <td>
                {l.medicineName}
                {l.manufacturer ? <span className="pb-bill-small"> {l.manufacturer}</span> : null}
              </td>
              <td>{l.batchNumber}</td>
              <td>{l.expiryText}</td>
              <td className="pb-num">{formatPaise(l.ratePaise)}</td>
              <td className="pb-num">{l.gstRateBp === null ? '' : gstText(l.gstRateBp)}</td>
              <td className="pb-num">{formatPaise(l.lineTotalPaise)}</td>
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
      {data.footerText ? <p className="pb-bill-footer">{data.footerText}</p> : null}
      {data.billedByName ? (
        <p className="pb-bill-small">{copy.billedBy.replace('{name}', data.billedByName)}</p>
      ) : null}
    </article>
  );
}
