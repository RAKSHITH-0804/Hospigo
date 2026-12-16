import { redirect } from 'next/navigation';
import { INVESTIGATIONS_HREF } from '@/config/investigations';

/** "Tests to bill" moved to the Investigations page (lab tests and scans together); the old address still works. */
export default function TestsToBillMovedPage(): never {
  redirect(INVESTIGATIONS_HREF);
}
