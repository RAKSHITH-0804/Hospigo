import { redirect } from 'next/navigation';
import { CounterScreen } from '@/components/pharmacy/counter/counter-screen';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { sessionConfig } from '@/config/session';
import { requireKind } from '@/lib/auth/guards';
import { fetchStaffOnServer } from '@/lib/patients/server';
import { apiPath } from '@/lib/pharmacy/billing-api';
import type { CounterMedicine, CounterPrefill, PaymentMode } from '@/lib/pharmacy/counter-types';
import { isOpenLine, prefillFromPrescription } from '@/lib/pharmacy/counter-prefill';
import type { RxDetail } from '@/lib/pharmacy/rx-types';

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The medicines of a prescription for the basket (every one that can be sold now) and one exact reason for each other one. */
async function prefillOf(consultationId: string): Promise<CounterPrefill | undefined> {
  const rx = await fetchStaffOnServer<RxDetail>(`/pharmacy/prescriptions/${consultationId}`);
  if (rx.status !== 'ok') return undefined;
  const lines = rx.data.lines;
  // one call for all the medicines, by id (never by name)
  const ids = [...new Set(lines.filter(isOpenLine).map((l) => l.medicineId!))];
  const found =
    ids.length === 0
      ? null
      : await fetchStaffOnServer<{ items: CounterMedicine[] }>(apiPath('counter/medicines'), {
          ids: ids.join(','),
        });
  const byId = new Map(
    (found && found.status === 'ok' ? found.data.items : []).map((m) => [m.id, m]),
  );
  // the brand names of the same medicine that are in stock, only for the ones that are out of stock
  const outIds = [...byId.values()]
    .filter((m) => m.blockedReason === 'OUT_OF_STOCK')
    .map((m) => m.id);
  const same = new Map<string, string[]>();
  if (outIds.length > 0) {
    const hint = await fetchStaffOnServer<{
      items: Array<{ medicineId: string; sameInStock?: string[] }>;
    }>('/pharmacy/stock/availability', { medicineIds: outIds.join(',') });
    if (hint.status === 'ok') {
      for (const item of hint.data.items) same.set(item.medicineId, item.sameInStock ?? []);
    }
  }
  return prefillFromPrescription(rx.data, consultationId, byId, same);
}

/**
 * Pharmacy, the counter: selling a medicine. Needs pharmacy.sales.write (a walk-in) or pharmacy.dispense.write; the
 * API checks the same on every call. The payment modes are fetched here (in parallel) so the page
 * paints with them; the basket itself is kept in memory only. `?rx=<id>` brings a prescription of the inbox.
 */
export default async function PharmacyCounterPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  const session = await requireKind('HOSPITAL');
  const may = (code: string) => session.permissions?.includes(code) ?? false;
  if (!may(PHARMACY_PERMISSION.salesWrite) && !may(PHARMACY_PERMISSION.dispenseWrite)) {
    redirect(`${sessionConfig.homeHospital}?notice=no-permission`);
  }
  const rxParam = ((await searchParams) ?? {}).rx;
  const rxId =
    typeof rxParam === 'string' && ID.test(rxParam) && may(PHARMACY_PERMISSION.dispenseWrite)
      ? rxParam
      : null;
  // Shifts are hidden from the screens on purpose (9 Dec 2026): the backend (tables, API, permissions, the require-an-open-shift rule, which is off by default) is dormant, not removed.
  const [modes, prefill] = await Promise.all([
    fetchStaffOnServer<{ items: PaymentMode[] }>(apiPath('counter/payment-modes')),
    rxId ? prefillOf(rxId) : Promise.resolve(undefined),
  ]);
  return (
    <div className="section-stack content-container-inner">
      <CounterScreen
        // a new prescription is a new sale: the screen starts again from its basket
        key={prefill?.prescriptionId ?? 'walk-in'}
        modes={modes.status === 'ok' ? modes.data.items : []}
        prefill={prefill}
        can={{
          priceChange: may(PHARMACY_PERMISSION.salesPriceChange),
          discount: may(PHARMACY_PERMISSION.salesDiscount),
          offers: may(PHARMACY_PERMISSION.offersApply),
          customers: may(PHARMACY_PERMISSION.customersRead),
          setGst: may(PHARMACY_PERMISSION.mastersWrite),
          setProfile: may(PHARMACY_PERMISSION.settingsWrite),
          // shortcuts to two lists of the pharmacy menu, offered on the same terms as the menu
          inbox: may(PHARMACY_PERMISSION.inboxRead) || may(PHARMACY_PERMISSION.prescriptionsPrint),
          bills:
            may(PHARMACY_PERMISSION.salesRead) ||
            may(PHARMACY_PERMISSION.salesWrite) ||
            may(PHARMACY_PERMISSION.dispenseWrite),
        }}
      />
    </div>
  );
}
