import { redirect } from 'next/navigation';
import { CounterScreen } from '@/components/pharmacy/counter/counter-screen';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { sessionConfig } from '@/config/session';
import { requireKind } from '@/lib/auth/guards';
import { fetchStaffOnServer } from '@/lib/patients/server';
import { apiPath } from '@/lib/pharmacy/billing-api';
import type { CounterRow } from '@/lib/pharmacy/billing-types';
import type { PaymentMode, ShiftNow } from '@/lib/pharmacy/counter-types';

/**
 * Pharmacy, the counter: selling a medicine. Needs pharmacy.sales.write (a walk-in) or pharmacy.dispense.write; the
 * API checks the same on every call. The payment modes and the shift are fetched here (in parallel) so the page
 * paints with them; the basket itself is kept in memory only.
 */
export default async function PharmacyCounterPage() {
  const session = await requireKind('HOSPITAL');
  const may = (code: string) => session.permissions?.includes(code) ?? false;
  if (!may(PHARMACY_PERMISSION.salesWrite) && !may(PHARMACY_PERMISSION.dispenseWrite)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const canShift = may(PHARMACY_PERMISSION.shiftUse);
  const [modes, shift, counters] = await Promise.all([
    fetchStaffOnServer<{ items: PaymentMode[] }>(apiPath('counter/payment-modes')),
    canShift ? fetchStaffOnServer<ShiftNow>(apiPath('shifts/current')) : Promise.resolve(null),
    canShift
      ? fetchStaffOnServer<{ items: CounterRow[] }>(apiPath('counters'))
      : Promise.resolve(null),
  ]);
  return (
    <div className="section-stack content-container-inner">
      <CounterScreen
        modes={modes.status === 'ok' ? modes.data.items : []}
        shift={shift && shift.status === 'ok' ? shift.data : { id: null }}
        counters={counters && counters.status === 'ok' ? counters.data.items : []}
        can={{
          priceChange: may(PHARMACY_PERMISSION.salesPriceChange),
          discount: may(PHARMACY_PERMISSION.salesDiscount),
          offers: may(PHARMACY_PERMISSION.offersApply),
          department: may(PHARMACY_PERMISSION.departmentSupply),
          customers: may(PHARMACY_PERMISSION.customersRead),
          shift: canShift,
        }}
      />
    </div>
  );
}
