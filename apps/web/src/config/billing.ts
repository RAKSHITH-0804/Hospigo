import { isPharmacyOnly } from '@/config/modules/pharmacy';
import { PHARMACY_PERMISSION as PH } from '@/config/pharmacy-permissions';
import { isRadiologyOnly, RADIOLOGY_PERMISSION as R } from '@/config/radiology-permissions';

/**
 * The Billing area: the money screens in one place. It is not a module and has no permission of its own: a tab, a
 * section or a list shows to who may already see what is in it. The API decides again on every call.
 */
export const BILLING_HREF = '/app/billing';

export const BILLING_TABS = ['collection', 'refunds', 'bills', 'dues'] as const;
export type BillingTab = (typeof BILLING_TABS)[number];

export const billingTabHref = (tab: BillingTab): string => `${BILLING_HREF}/${tab}`;

/** The daily collection opens where ANY of these is on (the API asks the same). */
export const MONEY_MODULES = ['OPD', 'IPD', 'RADIOLOGY', 'PHARMACY'] as const;

export const BILL_LISTS = ['consultation', 'tests', 'pharmacy', 'deposits'] as const;
export type BillList = (typeof BILL_LISTS)[number];

export type BillingAccess = {
  collection: boolean;
  refunds: { opd: boolean; ipd: boolean; pharmacy: boolean };
  bills: Record<BillList, boolean>;
  dues: boolean;
};

export function billingAccess(
  permissions: readonly string[] | undefined,
  enabledModules: readonly string[] | undefined,
): BillingAccess {
  const may = (code: string) => (permissions ?? []).includes(code);
  const on = (code: string) => (enabledModules ?? []).includes(code);
  const opdBills = on('OPD') && may('opd.billing.read');
  const sales = on('PHARMACY') && may(PH.salesRead);
  return {
    collection: may('opd.reports.read') && MONEY_MODULES.some(on),
    refunds: { opd: opdBills, ipd: on('IPD') && may('ipd.refunds.approve'), pharmacy: sales },
    bills: {
      consultation: opdBills,
      tests: opdBills || (on('RADIOLOGY') && may(R.billsRead)),
      pharmacy: sales,
      // the list names inpatients and shows amounts: both rights
      deposits: on('IPD') && may('ipd.admissions.read') && may('ipd.charges.read'),
    },
    dues: on('PHARMACY') && (may(PH.creditSettle) || may(PH.salesRead)),
  };
}

/** The tabs this person may open, in order. */
export function billingTabs(access: BillingAccess): BillingTab[] {
  const open: Record<BillingTab, boolean> = {
    collection: access.collection,
    refunds: Object.values(access.refunds).some(Boolean),
    bills: Object.values(access.bills).some(Boolean),
    dues: access.dues,
  };
  return BILLING_TABS.filter((tab) => open[tab]);
}

/**
 * The menu item: for who has at least one tab. People who work only in Pharmacy or only in Radiology do not get it:
 * their own menus already show their money, and a second entry would break their simple menu.
 */
export function showsBillingMenu(
  permissions: readonly string[] | undefined,
  enabledModules: readonly string[] | undefined,
): boolean {
  return (
    !isPharmacyOnly(permissions) &&
    !isRadiologyOnly(permissions) &&
    billingTabs(billingAccess(permissions, enabledModules)).length > 0
  );
}
