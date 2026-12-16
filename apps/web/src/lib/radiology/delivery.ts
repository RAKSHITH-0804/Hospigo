import { staffCopy } from '@/config/staff-copy';
import type { ReportDelivery } from './types';

const copy = staffCopy.radiology.reports;

/**
 * The line a person sees after a report is saved: what was saved, and what happened to the message to the patient. A
 * message that needs no remark (a repeat within the guard time) adds nothing.
 */
export function savedMessage(saved: string, delivery: ReportDelivery | undefined): string {
  const extra = delivery ? copy.delivery[delivery.status] : undefined;
  return extra ? `${saved} ${extra}` : saved;
}
