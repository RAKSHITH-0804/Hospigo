import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PrintButton } from '@/components/patients/print-button';
import { EmptyState } from '@/components/states/empty-state';
import { Alert } from '@/components/ui/alert';
import { formatPaise } from '@/config/money';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { errorMessageFor } from '@/lib/patients/client';
import { formatDateOnly } from '@/lib/patients/format';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import type { PoDetail } from '@/lib/pharmacy/po-types';
import { breakdownText } from '@/lib/pharmacy/stock-format';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { pharmacyTabHref } from '@/lib/pharmacy/tab-link';
import { Panel } from '@/components/ui/panel';
import { buttonVariants } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';

const copy = staffCopy.pharmacy.orders.printPage;

export const metadata: Metadata = { title: copy.pageTitle };

/**
 * The purchase order as a printed page (the order is sent by printing it or saving it as a PDF from the browser).
 * Needs pharmacy.stock.receive; the API checks the branch and the permission again.
 */
export default async function PurchaseOrderPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireKind('HOSPITAL');
  if (!(session.permissions ?? []).includes(PHARMACY_PERMISSION.stockReceive)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const { id } = await params;
  const hospitalName = session.hospitalName?.trim() || staffCopy.brand;
  const result = await fetchStaffOnServer<PoDetail>(
    `/pharmacy/purchase-orders/${encodeURIComponent(id)}`,
  );
  if (result.status === 'notFound') {
    return <EmptyState title={copy.notReady} description="" />;
  }
  if (result.status !== 'ok') {
    return <Alert tone="danger">{errorMessageFor(serverErrorCode(result))}</Alert>;
  }
  const order = result.data;

  return (
    <div className="visit-receipt-print-root section-stack content-container-inner">
      <div className="no-print">
        <PageHeader
          title={copy.pageTitle}
          actions={
            <>
              <Link
                href={pharmacyTabHref('orders')}
                className={buttonVariants({ variant: 'outline' })}
              >
                {copy.back}
              </Link>
              <PrintButton label={copy.print} />
            </>
          }
        />
      </div>
      <Panel label={copy.heading.replace('{number}', order.number)} className="ph-po-preview">
        <section
          className="visit-receipt ph-po-print"
          aria-label={copy.heading.replace('{number}', order.number)}
        >
          <p className="visit-receipt-hospital type-heading font-semibold">{hospitalName}</p>
          <p className="type-label text-muted-foreground">
            {copy.heading.replace('{number}', order.number)}
          </p>
          <dl className="patient-slip-details">
            {[
              [copy.to, order.supplier.name ?? ''],
              [copy.date, formatDateOnly(order.createdAt.slice(0, 10))],
              ...(order.expectedDate ? [[copy.expected, formatDateOnly(order.expectedDate)]] : []),
              ...(order.note ? [[copy.note, order.note]] : []),
            ].map(([label, value]) => (
              <div key={label} className="patient-slip-row">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          <table className="visit-receipt-lines">
            <thead>
              <tr>
                <th scope="col">{copy.columns.no}</th>
                <th scope="col">{copy.columns.medicine}</th>
                <th scope="col">{copy.columns.quantity}</th>
                <th scope="col" className="visit-receipt-amount">
                  {copy.columns.price}
                </th>
              </tr>
            </thead>
            <tbody>
              {order.lines.map((l, index) => (
                <tr key={l.id}>
                  <td>{index + 1}</td>
                  <td>
                    {l.medicineName}
                    <span className="type-small block text-muted-foreground">{l.medicineCode}</span>
                  </td>
                  <td>{breakdownText(l.ordered, l)}</td>
                  <td className="visit-receipt-amount">
                    {l.expectedPricePaise === null ? '' : formatPaise(l.expectedPricePaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </Panel>
    </div>
  );
}
