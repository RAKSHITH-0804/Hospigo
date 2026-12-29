'use client';

import * as navigation from 'next/navigation';
import { NavIcon } from '@/components/shell/nav-icon';
import { pageIconFor } from '@/config/page-icons';

/** Always defined in the app; the fallback keeps page specs that mock next/navigation working. */
const usePath: () => string | null = navigation.usePathname ?? (() => null);

/** The icon tile beside a page title, chosen by the address (nothing for an address with no section). */
export function PageIcon({ name }: { name?: string }) {
  const path = usePath() ?? '';
  const icon = name ?? pageIconFor(path);
  if (!icon) return null;
  return (
    <span className="page-icon no-print" aria-hidden="true">
      <NavIcon name={icon} />
    </span>
  );
}
