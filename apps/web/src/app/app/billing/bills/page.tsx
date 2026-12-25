import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ConsultationBillList, DepositReceiptList } from '@/components/billing/bill-lists';
import { ReceiptsList } from '@/components/investigations/receipts-list';
import { BillsScreen } from '@/components/pharmacy/bills-screen';
import { buttonVariants } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { BILL_LISTS, billingAccess, billingNotice, billingTabHref } from '@/config/billing';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import {
  API_CONSULTATION_BILLS,
  API_DEPOSIT_RECEIPTS,
  type ConsultationBillRow,
  type DepositReceiptRow,
  type Page,
} from '@/lib/billing/types';
import { fetchStaffOnServer, serverErrorCode } from '@/lib/patients/server';
import { apiPath } from '@/lib/pharmacy/billing-api';
import type { Paged } from '@/lib/pharmacy/billing-types';
import type { SaleRow } from '@/lib/pharmacy/bills-types';
import { API_INVESTIGATIONS_RECEIPTS, type ReceiptsResponse } from '@/lib/radiology/types';
import { cn } from '@/lib/utils';

const copy = staffCopy.billingArea.bills;

export const metadata: Metadata = { title: copy.title };

/** The bills of the branch, one kind at a time (only the open list is fetched), each kind by its own right. */
export default async function BillingBillsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireKind('HOSPITAL');
  const permissions = session.permissions ?? [];
  const may = (code: string) => permissions.includes(code);
  const modules = (session.enabledModules ?? []).map((m) => m.code);
  const show = billingAccess(permissions, modules).bills;
  const lists = BILL_LISTS.filter((list) => show[list]);
  if (lists.length === 0) {
    redirect(`${sessionConfig.homeHospital}?notice=${billingNotice(modules)}`);
  }
  const asked = (await searchParams)?.list;
  const open = lists.find((list) => list === asked) ?? lists[0]!;

  async function content() {
    if (open === 'consultation') {
      const result = await fetchStaffOnServer<Page<ConsultationBillRow>>(API_CONSULTATION_BILLS);
      return (
        <ConsultationBillList
          initial={result.status === 'ok' ? result.data : null}
          canPrint={may('opd.visits.read')}
        />
      );
    }
    if (open === 'deposits') {
      const result = await fetchStaffOnServer<Page<DepositReceiptRow>>(API_DEPOSIT_RECEIPTS);
      return (
        <DepositReceiptList
          initial={result.status === 'ok' ? result.data : null}
          canPrint={may('ipd.deposits.collect')}
        />
      );
    }
    if (open === 'tests') {
      const result = await fetchStaffOnServer<ReceiptsResponse>(API_INVESTIGATIONS_RECEIPTS);
      return (
        <ReceiptsList
          initial={result.status === 'ok' ? result.data : null}
          initialErrorCode={result.status === 'ok' ? null : serverErrorCode(result)}
          canRefund={may('opd.refunds.request')}
        />
      );
    }
    const result = await fetchStaffOnServer<Paged<SaleRow>>(apiPath('sales'));
    return (
      <div className="section-stack content-container-inner">
        <PageHeader title={copy.lists.pharmacy!} />
        <BillsScreen
          initial={result.status === 'ok' ? result.data : null}
          mineOnly={false}
          canReturn={may(PHARMACY_PERMISSION.returnsCreate)}
        />
      </div>
    );
  }

  return (
    <div className="section-stack">
      {lists.length > 1 ? (
        <nav aria-label={copy.listsLabel} className="kit-filters no-print">
          {lists.map((list) => (
            <Link
              key={list}
              href={`${billingTabHref('bills')}?list=${list}`}
              aria-current={open === list ? 'page' : undefined}
              className={cn(
                buttonVariants({ variant: open === list ? 'default' : 'outline' }),
                'touch-target',
              )}
            >
              {copy.lists[list]}
            </Link>
          ))}
        </nav>
      ) : null}
      {await content()}
    </div>
  );
}
