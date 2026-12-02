import type { BadgeVariant } from '@/components/ui/badge';
import { staffCopy } from '@/config/staff-copy';

/**
 * The ONE place that says how a status looks and what it is called: the visit status, the payment
 * status, the refund request status and the hospital status (HQ). The words come from staff-copy. A status is always shown as
 * words, the colour only supports it. (Before this file there were four separate maps, and WAITING
 * was amber in one place and blue in another.)
 */
export type StatusKind = 'visit' | 'payment' | 'refund' | 'hospital';

type Entry = { label: string; variant: BadgeVariant };

const visitCopy = () => staffCopy.opd.tabs;
const paymentCopy = () => staffCopy.opd.receipt;
const refundCopy = () => staffCopy.opd.tests.refunds;

export function statusEntry(kind: StatusKind, value: string): Entry | null {
  switch (kind) {
    case 'visit': {
      const c = visitCopy();
      const map: Record<string, Entry> = {
        AWAITING_PAYMENT: { label: c.statusAwaitingPayment, variant: 'warning' },
        WAITING: { label: c.statusWaiting, variant: 'warning' },
        IN_CONSULTATION: { label: c.statusInConsultation, variant: 'info' },
        COMPLETED: { label: c.statusCompleted, variant: 'success' },
        CANCELLED: { label: c.statusCancelled, variant: 'neutral' },
      };
      return map[value] ?? null;
    }
    case 'payment': {
      const c = paymentCopy();
      const map: Record<string, Entry> = {
        PAID: { label: c.statusPaid, variant: 'success' },
        PART_PAID: { label: c.statusPartPaid, variant: 'warning' },
        UNPAID: { label: c.statusUnpaid, variant: 'danger' },
      };
      return map[value] ?? null;
    }
    case 'hospital': {
      const c = staffCopy.hqUi.home;
      const map: Record<string, Entry> = {
        ACTIVE: { label: c.statusActive, variant: 'success' },
        INACTIVE: { label: c.statusInactive, variant: 'neutral' },
        SUSPENDED: { label: c.statusSuspended, variant: 'warning' },
      };
      return map[value] ?? null;
    }
    case 'refund': {
      const c = refundCopy();
      const map: Record<string, Entry> = {
        REQUESTED: { label: c.statusRequested, variant: 'warning' },
        APPROVED: { label: c.statusApproved, variant: 'success' },
        REJECTED: { label: c.statusRejected, variant: 'neutral' },
      };
      return map[value] ?? null;
    }
  }
}
