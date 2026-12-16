import { redirect } from 'next/navigation';
import { INVESTIGATIONS_HREF } from '@/config/investigations';

/** The "Lab and radiology" placeholder is gone: lab tests and scans are billed from Investigations. */
export default function LabMovedPage(): never {
  redirect(INVESTIGATIONS_HREF);
}
