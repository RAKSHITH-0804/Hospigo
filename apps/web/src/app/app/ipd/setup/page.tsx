import { redirect } from 'next/navigation';
import { IPD_SETUP_HREF } from '@/lib/ipd/routes';

/** IPD setup moved to Settings: old links and bookmarks keep working (the new page checks the right). */
export default function OldIpdSetupPage() {
  redirect(IPD_SETUP_HREF);
}
