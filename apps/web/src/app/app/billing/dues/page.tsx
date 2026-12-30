import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { DuesScreen } from '@/components/pharmacy/dues-screen';
import { PageHeader } from '@/components/ui/page-header';
import { billingAccess, billingNotice } from '@/config/billing';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { fetchStaffOnServer } from '@/lib/patients/server';
import { apiPath } from '@/lib/pharmacy/billing-api';
import type { Paged } from '@/lib/pharmacy/billing-types';
import type { DueRow } from '@/lib/pharmacy/credit-types';

const copy = staffCopy.billingArea.dues;

export const metadata: Metadata = { title: copy.title };

/** Pharmacy dues, the same screen as in the Pharmacy (inpatient balances are not built). */
export default async function BillingDuesPage() {
  const session = await requireKind('HOSPITAL');
  const permissions = session.permissions ?? [];
  const modules = (session.enabledModules ?? []).map((m) => m.code);
  if (!billingAccess(permissions, modules).dues) {
    redirect(`${sessionConfig.homeHospital}?notice=${billingNotice(modules)}`);
  }
  const dues = await fetchStaffOnServer<Paged<DueRow>>(apiPath('dues'));
  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.title} />
      <div className="ui-panel ui-panel-table">
        <DuesScreen
          title={copy.title}
          initial={dues.status === 'ok' ? dues.data : null}
          canSettle={permissions.includes(PHARMACY_PERMISSION.creditSettle)}
          canExport={permissions.includes(PHARMACY_PERMISSION.salesRead)}
        />
      </div>
    </div>
  );
}
