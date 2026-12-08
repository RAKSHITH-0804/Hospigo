import { redirect } from 'next/navigation';
import { CounterScreen } from '@/components/pharmacy/counter/counter-screen';
import { PHARMACY_PERMISSION } from '@/config/pharmacy-permissions';
import { sessionConfig } from '@/config/session';
import { requireKind } from '@/lib/auth/guards';
import { fetchStaffOnServer } from '@/lib/patients/server';
import { apiPath } from '@/lib/pharmacy/billing-api';
import type { CounterRow } from '@/lib/pharmacy/billing-types';
import type {
  CounterMedicine,
  CounterPrefill,
  PaymentMode,
  ShiftNow,
} from '@/lib/pharmacy/counter-types';
import type { RxDetail } from '@/lib/pharmacy/rx-types';

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** A prescription of the inbox as basket lines: only catalogue medicines that can be sold now and are still pending. */
async function prefillOf(consultationId: string): Promise<CounterPrefill | undefined> {
  const rx = await fetchStaffOnServer<RxDetail>(`/pharmacy/prescriptions/${consultationId}`);
  if (rx.status !== 'ok') return undefined;
  const items: CounterPrefill['items'] = [];
  const skipped: string[] = [];
  await Promise.all(
    rx.data.lines.map(async (line) => {
      if (line.status !== 'PENDING' && line.status !== 'PARTLY_GIVEN') {
        skipped.push(line.medicineName);
        return;
      }
      if (!line.medicineId) {
        skipped.push(line.medicineName);
        return;
      }
      const found = await fetchStaffOnServer<{ items: CounterMedicine[] }>(
        apiPath('counter/medicines'),
        { q: line.medicineName.slice(0, 60) },
      );
      const medicine =
        found.status === 'ok' ? found.data.items.find((m) => m.id === line.medicineId) : undefined;
      if (!medicine || !medicine.canSell) {
        skipped.push(line.medicineName);
        return;
      }
      items.push({ prescriptionItemId: line.id, medicine });
    }),
  );
  const order = new Map(rx.data.lines.map((l, i) => [l.id, i]));
  items.sort(
    (a, b) => (order.get(a.prescriptionItemId) ?? 0) - (order.get(b.prescriptionItemId) ?? 0),
  );
  return {
    prescriptionId: consultationId,
    patientName: rx.data.patient.name,
    doctorName: rx.data.doctorName,
    items,
    skipped,
  };
}

/**
 * Pharmacy, the counter: selling a medicine. Needs pharmacy.sales.write (a walk-in) or pharmacy.dispense.write; the
 * API checks the same on every call. The payment modes and the shift are fetched here (in parallel) so the page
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
  const canShift = may(PHARMACY_PERMISSION.shiftUse);
  const [modes, shift, counters, prefill] = await Promise.all([
    fetchStaffOnServer<{ items: PaymentMode[] }>(apiPath('counter/payment-modes')),
    canShift ? fetchStaffOnServer<ShiftNow>(apiPath('shifts/current')) : Promise.resolve(null),
    canShift
      ? fetchStaffOnServer<{ items: CounterRow[] }>(apiPath('counters'))
      : Promise.resolve(null),
    rxId ? prefillOf(rxId) : Promise.resolve(undefined),
  ]);
  return (
    <div className="section-stack content-container-inner">
      <CounterScreen
        // a new prescription is a new sale: the screen starts again from its basket
        key={prefill?.prescriptionId ?? 'walk-in'}
        modes={modes.status === 'ok' ? modes.data.items : []}
        shift={shift && shift.status === 'ok' ? shift.data : { id: null }}
        counters={counters && counters.status === 'ok' ? counters.data.items : []}
        prefill={prefill}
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
