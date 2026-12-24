import Link from 'next/link';
import { staffCopy } from '@/config/staff-copy';

/** The small link a working page shows, in place of a setting, to people who may change it. */
export function ChangeInSettings({ section }: { section: string }) {
  return (
    <p className="type-small">
      <Link
        href={`/app/settings/${section}`}
        className="touch-link text-primary underline underline-offset-4"
      >
        {staffCopy.pharmacy.nav.changeInSettings}
      </Link>
    </p>
  );
}
