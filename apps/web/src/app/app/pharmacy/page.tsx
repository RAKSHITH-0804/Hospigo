import { PurchaseOrdersScreen } from '@/components/pharmacy/purchase-orders-screen';
import { RxInbox } from '@/components/pharmacy/rx-inbox';
import { TransfersScreen } from '@/components/pharmacy/transfers-screen';
import { OpeningStockPanel } from '@/components/pharmacy/opening-stock-panel';
import { MissingGstPanel } from '@/components/pharmacy/missing-gst-panel';
import { StockAlertsPanel } from '@/components/pharmacy/stock-alerts-panel';
import { MedicinesScreen } from '@/components/pharmacy/medicines-screen';
import { BillingSettingsScreen } from '@/components/pharmacy/billing-settings-screen';
import { PharmacyHome, type PharmacyTab } from '@/components/pharmacy/pharmacy-home';
import { StockChangesScreen } from '@/components/pharmacy/stock-changes-screen';
import { ReportsScreen } from '@/components/pharmacy/reports-screen';
import { DepartmentScreen } from '@/components/pharmacy/department-screen';
import { ShiftsScreen } from '@/components/pharmacy/shifts-screen';
import { ReturnsScreen } from '@/components/pharmacy/returns-screen';
import { OffersScreen } from '@/components/pharmacy/offers-screen';
import { CustomersScreen } from '@/components/pharmacy/customers-screen';
import { DuesScreen } from '@/components/pharmacy/dues-screen';
import { BillsScreen } from '@/components/pharmacy/bills-screen';
import { StockScreen } from '@/components/pharmacy/stock-screen';
import { SuppliersScreen } from '@/components/pharmacy/suppliers-screen';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import { COUNTER_HREF } from '@/lib/pharmacy/billing-links';
import { requireKind } from '@/lib/auth/guards';
import { fetchStaffOnServer, serverErrorCode, type ServerFetch } from '@/lib/patients/server';
import { API_PHARMACY_STOCK_OVERVIEW, type OverviewResponse } from '@/lib/pharmacy/stock-types';
import { API_PHARMACY_SUPPLIERS, type SuppliersResponse } from '@/lib/pharmacy/supplier-types';
import { API_PHARMACY_MEDICINES, type MedicinesResponse } from '@/lib/pharmacy/types';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { apiPath } from '@/lib/pharmacy/billing-api';
import type { DepartmentSummary, ShiftRow, ShiftView } from '@/lib/pharmacy/shifts-types';
import type { ReturnRow } from '@/lib/pharmacy/returns-types';
import type { OfferRow } from '@/lib/pharmacy/offers-types';
import type { CustomerRow, DueRow } from '@/lib/pharmacy/credit-types';
import type { SaleRow } from '@/lib/pharmacy/bills-types';
import type {
  BillingSettings,
  CounterRow,
  Paged,
  ProfileAnswer,
} from '@/lib/pharmacy/billing-types';
import { allowedPharmacyTabs } from '@/config/pharmacy-nav';
import { PHARMACY_TAB_PARAM } from '@/lib/pharmacy/tab-link';

/**
 * Pharmacy home (P1-1, P1-2): one tab per list the person may use. The layout already checked the module
 * switch and a Pharmacy permission; each tab needs its own permission, and the API still decides every
 * call. The first page of a list is fetched here so the page paints with data.
 */
export default async function PharmacyPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  const wanted = ((await searchParams) ?? {})[PHARMACY_TAB_PARAM];
  const session = await requireKind('HOSPITAL');
  const may = (code: string) => session.permissions?.includes(code) ?? false;
  // Only the list that is open is built and fetched (the sidebar links to ?tab=). No tab: the first list the person may
  // open (the dashboard replaces this default in a later step).
  const allowedTabs = allowedPharmacyTabs(session.permissions);
  const target =
    typeof wanted === 'string' && allowedTabs.includes(wanted) ? wanted : (allowedTabs[0] ?? '');
  const is = (tab: string) => target === tab;
  // Every permitted first page is asked for at once (the awaits below find the answer already on its way).
  const asked = new Map<string, Promise<unknown>>();
  const get = <T,>(path: string): Promise<ServerFetch<T>> => {
    if (!asked.has(path)) asked.set(path, fetchStaffOnServer<T>(path));
    return asked.get(path) as Promise<ServerFetch<T>>;
  };
  const mayReadSalesNow = may(PHARMACY_PERMISSION.salesRead);
  const prefetch: Array<[boolean, string]> = [
    [is('medicines') && may(PHARMACY_PERMISSION.mastersRead), API_PHARMACY_MEDICINES],
    [is('suppliers') && may(PHARMACY_PERMISSION.mastersRead), API_PHARMACY_SUPPLIERS],
    [is('stock') && may(PHARMACY_PERMISSION.stockRead), API_PHARMACY_STOCK_OVERVIEW],
    [
      is('bills') &&
        (mayReadSalesNow ||
          may(PHARMACY_PERMISSION.salesWrite) ||
          may(PHARMACY_PERMISSION.dispenseWrite)),
      apiPath(mayReadSalesNow ? 'sales' : 'sales/mine'),
    ],
    [is('shifts') && may(PHARMACY_PERMISSION.shiftUse), apiPath('shifts/current')],
    [
      is('shifts') && (may(PHARMACY_PERMISSION.shiftUse) || may(PHARMACY_PERMISSION.shiftReview)),
      apiPath('shifts'),
    ],
    [is('shifts') && may(PHARMACY_PERMISSION.shiftUse), apiPath('counters')],
    [is('department') && mayReadSalesNow, apiPath('sales/department-summary')],
    [is('returns') && mayReadSalesNow, apiPath('returns')],
    [is('offers') && may(PHARMACY_PERMISSION.offersManage), apiPath('offers')],
    [is('customers') && may(PHARMACY_PERMISSION.customersRead), apiPath('customers')],
    [is('dues') && (may(PHARMACY_PERMISSION.creditSettle) || mayReadSalesNow), apiPath('dues')],
    [is('settings') && may(PHARMACY_PERMISSION.settingsWrite), apiPath('profile')],
    [is('settings') && may(PHARMACY_PERMISSION.settingsWrite), apiPath('billing-settings')],
    [
      is('settings') &&
        may(PHARMACY_PERMISSION.settingsWrite) &&
        may(PHARMACY_PERMISSION.shiftReview),
      apiPath('counters'),
    ],
  ];
  for (const [allowed, path] of prefetch) if (allowed) void get(path);

  const tabs: PharmacyTab[] = [];

  if ((is('medicines') || is('suppliers')) && may(PHARMACY_PERMISSION.mastersRead)) {
    // Only the list that is open is asked for.
    const medicines = is('medicines') ? await get<MedicinesResponse>(API_PHARMACY_MEDICINES) : null;
    const suppliers = is('suppliers') ? await get<SuppliersResponse>(API_PHARMACY_SUPPLIERS) : null;
    if (medicines)
      tabs.push({
        value: 'medicines',
        content: (
          <div className="section-stack">
            <MedicinesScreen
              initial={medicines.status === 'ok' ? medicines.data : null}
              initialErrorCode={medicines.status === 'ok' ? null : serverErrorCode(medicines)}
              canWrite={may(PHARMACY_PERMISSION.mastersWrite)}
              activeBranchId={session.activeBranchId ?? ''}
            />
            <MissingGstPanel canWrite={may(PHARMACY_PERMISSION.mastersWrite)} />
          </div>
        ),
      });
    if (suppliers)
      tabs.push({
        value: 'suppliers',
        content: (
          <SuppliersScreen
            initial={suppliers.status === 'ok' ? suppliers.data : null}
            initialErrorCode={suppliers.status === 'ok' ? null : serverErrorCode(suppliers)}
            canWrite={may(PHARMACY_PERMISSION.mastersWrite)}
          />
        ),
      });
  }

  if (is('stock') && may(PHARMACY_PERMISSION.stockRead)) {
    const overview = await get<OverviewResponse>(API_PHARMACY_STOCK_OVERVIEW);
    tabs.push({
      value: 'stock',
      content: (
        <div className="section-stack">
          <StockScreen
            initial={overview.status === 'ok' ? overview.data : null}
            initialErrorCode={overview.status === 'ok' ? null : serverErrorCode(overview)}
            canReceive={may(PHARMACY_PERMISSION.stockReceive)}
            canAdjust={may(PHARMACY_PERMISSION.stockAdjust)}
            canSettings={may(PHARMACY_PERMISSION.settingsWrite)}
          />
          <StockAlertsPanel />
        </div>
      ),
    });
  }

  if (is('opening') && may(PHARMACY_PERMISSION.stockReceive)) {
    tabs.push({
      value: 'opening',
      content: <OpeningStockPanel canPost={may(PHARMACY_PERMISSION.stockImport)} />,
    });
  }

  if (
    is('inbox') &&
    (may(PHARMACY_PERMISSION.inboxRead) || may(PHARMACY_PERMISSION.prescriptionsPrint))
  ) {
    tabs.unshift({
      value: 'inbox',
      content: (
        <RxInbox
          canMark={
            may(PHARMACY_PERMISSION.dispenseWrite) || may(PHARMACY_PERMISSION.prescriptionsPrint)
          }
          canPrint={may(PHARMACY_PERMISSION.prescriptionsPrint)}
          canBill={may(PHARMACY_PERMISSION.dispenseWrite)}
          canLog={may(PHARMACY_PERMISSION.settingsWrite)}
          canSettings={may(PHARMACY_PERMISSION.settingsWrite)}
        />
      ),
    });
  }

  if (is('orders') && may(PHARMACY_PERMISSION.stockReceive)) {
    tabs.push({
      value: 'orders',
      content: (
        <PurchaseOrdersScreen
          canApprove={may(PHARMACY_PERMISSION.settingsWrite)}
          canSettings={may(PHARMACY_PERMISSION.settingsWrite)}
        />
      ),
    });
  }

  if (is('transfers') && may(PHARMACY_PERMISSION.stockAdjust)) {
    tabs.push({
      value: 'transfers',
      content: <TransfersScreen activeBranchId={session.activeBranchId ?? ''} />,
    });
  }

  if (
    is('changes') &&
    (may(PHARMACY_PERMISSION.stockWriteoff) || may(PHARMACY_PERMISSION.stockAdjust))
  ) {
    tabs.push({
      value: 'changes',
      content: (
        <StockChangesScreen
          canWriteOff={may(PHARMACY_PERMISSION.stockWriteoff)}
          canCount={may(PHARMACY_PERMISSION.stockAdjust)}
          canAudit={may(PHARMACY_PERMISSION.stockAudit)}
        />
      ),
    });
  }

  // Bills: everyone who may read sales sees all bills of the branch; a seller sees only their own (sales/mine)
  const mayReadSales = may(PHARMACY_PERMISSION.salesRead);
  if (
    is('bills') &&
    (mayReadSales || may(PHARMACY_PERMISSION.salesWrite) || may(PHARMACY_PERMISSION.dispenseWrite))
  ) {
    const bills = await get<Paged<SaleRow>>(apiPath(mayReadSales ? 'sales' : 'sales/mine'));
    tabs.push({
      value: 'bills',
      content: (
        <BillsScreen
          initial={bills.status === 'ok' ? bills.data : null}
          mineOnly={!mayReadSales}
          canReturn={may(PHARMACY_PERMISSION.returnsCreate)}
        />
      ),
    });
  }

  if (is('reports') && may(PHARMACY_PERMISSION.reportsRead)) {
    tabs.push({
      value: 'reports',
      content: <ReportsScreen canRegister={may(PHARMACY_PERMISSION.registerRead)} />,
    });
  }

  const mayShiftUse = may(PHARMACY_PERMISSION.shiftUse);
  if (is('shifts') && (mayShiftUse || may(PHARMACY_PERMISSION.shiftReview))) {
    const [mine, list, counters] = await Promise.all([
      mayShiftUse ? get<ShiftView>(apiPath('shifts/current')) : Promise.resolve(null),
      get<Paged<ShiftRow>>(apiPath('shifts')),
      mayShiftUse ? get<{ items: CounterRow[] }>(apiPath('counters')) : Promise.resolve(null),
    ]);
    tabs.push({
      value: 'shifts',
      content: (
        <ShiftsScreen
          initialMine={mine && mine.status === 'ok' ? mine.data : null}
          initialList={list.status === 'ok' ? list.data : null}
          counters={counters && counters.status === 'ok' ? counters.data.items : []}
          canUse={mayShiftUse}
          canReview={may(PHARMACY_PERMISSION.shiftReview)}
        />
      ),
    });
  }

  if (is('department') && mayReadSales) {
    const department = await get<DepartmentSummary>(apiPath('sales/department-summary'));
    tabs.push({
      value: 'department',
      content: <DepartmentScreen initial={department.status === 'ok' ? department.data : null} />,
    });
  }

  if (is('returns') && mayReadSales) {
    const returns = await get<Paged<ReturnRow>>(apiPath('returns'));
    tabs.push({
      value: 'returns',
      content: <ReturnsScreen initial={returns.status === 'ok' ? returns.data : null} />,
    });
  }

  if (is('offers') && may(PHARMACY_PERMISSION.offersManage)) {
    const offers = await get<Paged<OfferRow>>(apiPath('offers'));
    tabs.push({
      value: 'offers',
      content: <OffersScreen initial={offers.status === 'ok' ? offers.data : null} />,
    });
  }

  if (is('customers') && may(PHARMACY_PERMISSION.customersRead)) {
    const customers = await get<Paged<CustomerRow>>(apiPath('customers'));
    tabs.push({
      value: 'customers',
      content: (
        <CustomersScreen
          initial={customers.status === 'ok' ? customers.data : null}
          canWrite={may(PHARMACY_PERMISSION.customersWrite)}
          canSetCredit={may(PHARMACY_PERMISSION.customersWrite)}
        />
      ),
    });
  }

  if (is('dues') && (may(PHARMACY_PERMISSION.creditSettle) || mayReadSales)) {
    const dues = await get<Paged<DueRow>>(apiPath('dues'));
    tabs.push({
      value: 'dues',
      content: (
        <DuesScreen
          initial={dues.status === 'ok' ? dues.data : null}
          canSettle={may(PHARMACY_PERMISSION.creditSettle)}
          canExport={mayReadSales}
        />
      ),
    });
  }

  if (is('settings') && may(PHARMACY_PERMISSION.settingsWrite)) {
    // profile, billing rules and counters are asked together (one wait, not three)
    const [profile, rules, counters] = await Promise.all([
      get<ProfileAnswer>(apiPath('profile')),
      get<BillingSettings>(apiPath('billing-settings')),
      may(PHARMACY_PERMISSION.shiftReview)
        ? get<{ items: CounterRow[] }>(apiPath('counters'))
        : Promise.resolve(null),
    ]);
    tabs.push({
      value: 'settings',
      content: (
        <BillingSettingsScreen
          profile={profile.status === 'ok' ? profile.data : null}
          settings={rules.status === 'ok' ? rules.data : null}
          counters={counters && counters.status === 'ok' ? counters.data.items : null}
          activeBranchId={session.activeBranchId ?? ''}
        />
      ),
    });
  }

  return (
    <PharmacyHome
      tabs={tabs}
      initialTab={target}
      actions={
        may(PHARMACY_PERMISSION.salesWrite) || may(PHARMACY_PERMISSION.dispenseWrite) ? (
          <Link
            href={COUNTER_HREF}
            className={buttonVariants({ variant: 'default' })}
            data-testid="pb-new-sale-link"
          >
            {staffCopy.pharmacy.billing.newSale}
          </Link>
        ) : null
      }
    />
  );
}
