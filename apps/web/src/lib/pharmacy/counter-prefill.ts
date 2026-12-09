import { staffCopy } from '@/config/staff-copy';
import { readableRx } from '@/lib/pharmacy/rx-readable';
import { prescribedLine } from '@/lib/pharmacy/counter-basket';
import type { CounterMedicine, CounterPrefill } from '@/lib/pharmacy/counter-types';
import type { RxDetail, RxLine } from '@/lib/pharmacy/rx-types';

const reasons = staffCopy.pharmacy.billing.counter.prescription.reasons;
const line = (key: string, name: string, same?: string) =>
  (reasons[key] ?? '').replace('{name}', name).replace('{same}', same ?? '');

/** A line the pharmacist may still give: pending or partly given, and a catalogue medicine. */
export const isOpenLine = (l: RxLine): boolean =>
  (l.status === 'PENDING' || l.status === 'PARTLY_GIVEN') && !!l.medicineId;

/**
 * The basket of a prescription: every medicine that can be sold now, with the quantity the prescription asks for, and one
 * exact sentence for each medicine that could not come across (GST not set, out of stock with what else is in stock, not
 * in the medicine list, not at this branch, already given or marked).
 */
export function prefillFromPrescription(
  rx: RxDetail,
  consultationId: string,
  byId: ReadonlyMap<string, CounterMedicine>,
  sameInStock: ReadonlyMap<string, readonly string[]>,
): CounterPrefill {
  const items: CounterPrefill['items'] = [];
  const skipped: string[] = [];
  for (const l of rx.lines) {
    if (!l.medicineId) {
      skipped.push(line('NOT_LISTED', l.medicineName));
      continue;
    }
    if (!isOpenLine(l)) {
      const key =
        l.status === 'GIVEN'
          ? 'DONE_GIVEN'
          : l.status === 'EXPIRED'
            ? 'DONE_EXPIRED'
            : 'DONE_MARKED';
      skipped.push(line(key, l.medicineName));
      continue;
    }
    const medicine = byId.get(l.medicineId);
    if (!medicine) {
      skipped.push(line('NOT_AT_BRANCH', l.medicineName));
      continue;
    }
    if (!medicine.canSell) {
      const reason = medicine.blockedReason ?? 'OUT_OF_STOCK';
      const others = sameInStock.get(medicine.id) ?? [];
      skipped.push(
        reason === 'OUT_OF_STOCK' && others.length > 0
          ? line('OUT_OF_STOCK_SAME', l.medicineName, others.join(', '))
          : line(reason, l.medicineName),
      );
      continue;
    }
    items.push({
      prescriptionItemId: l.id,
      medicine,
      ...prescribedLine(medicine, l.prescribedUnits),
      prescribed: readableRx(l),
    });
  }
  return {
    prescriptionId: consultationId,
    patientName: rx.patient.name,
    patientPhone: rx.patient.phone ?? undefined,
    doctorName: rx.doctorName,
    items,
    skipped,
  };
}
