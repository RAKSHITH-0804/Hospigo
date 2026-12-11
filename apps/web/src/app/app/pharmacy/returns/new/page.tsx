import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ReturnScreen } from '@/components/pharmacy/return-screen';
import { EmptyState } from '@/components/states/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { fetchStaffOnServer } from '@/lib/patients/server';
import type { SaleView } from '@/lib/pharmacy/bills-types';
import type { SaleReturnsAnswer } from '@/lib/pharmacy/returns-types';

const copy = staffCopy.pharmacy.billing.returns.page;

export const metadata: Metadata = { title: copy.title };

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Return items of one bill (`?sale=<id>`). Needs pharmacy.returns.create; the API checks it and the bill again. */
export default async function NewReturnPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireKind('HOSPITAL');
  if (!(session.permissions ?? []).includes(PHARMACY_PERMISSION.returnsCreate)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const sale = ((await searchParams) ?? {}).sale;
  if (typeof sale !== 'string' || !ID.test(sale)) {
    return <EmptyState title={copy.notReady} description="" />;
  }
  const [bill, earlier] = await Promise.all([
    fetchStaffOnServer<SaleView>(`/pharmacy/sales/${encodeURIComponent(sale)}`),
    fetchStaffOnServer<SaleReturnsAnswer>(`/pharmacy/sales/${encodeURIComponent(sale)}/returns`),
  ]);
  if (bill.status !== 'ok') {
    return <EmptyState title={copy.notReady} description="" />;
  }
  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.title} />
      <ReturnScreen bill={bill.data} earlier={earlier.status === 'ok' ? earlier.data.items : []} />
    </div>
  );
}
